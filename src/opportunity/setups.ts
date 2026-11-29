/**
 * Set-up opportunities, by the Definition in docs/plans/opportunities.md: a
 * set-up is a position one of the punishing side's moves enters where a reply
 * the band plays `shareFloor` or more is a mistake, and it ranks by reach ×
 * payoff. Only the erring side's moves carry chances: the punishing side's
 * route is its choice, so each of its candidates counts as certain.
 *
 * Like `findOpportunities`, `findSetups` is a pure function of the answers so
 * far that returns the requests still missing; the host answers them and
 * calls again. Within one call each position's outcome is worked out once
 * (`outcomes`, keyed by position and moves left), and every set-up whose
 * lines pass through it reads that, so transpositions and nested set-ups
 * share the work. Not built yet: the cap at the set-up a concession entered,
 * and the guide's moves as candidates where Stockfish doesn't list them.
 */
import { MISTAKE_LOSS, moveLoss } from '@/analysis/quality';
import {
  type Analysis,
  isFinal,
  resultEvaluation,
  scoreFor,
  sketchOnly,
} from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { LikeliestFirst } from '@/lesson/likeliestFirst';

import { type Move, reachOf } from './finder';
import { type Limits, LIMITS } from './limits';
import { obviouslyWon } from './payoff';
import { type Answers, legalChild, type Node, type Request, resultAt, walkTo } from './walk';

/** A likely mistake at a set-up: the erring side's reply, its share of the band's games, and what it gives away. */
export interface SetupMistake {
  readonly uci: Uci;
  readonly share: number;
  readonly cost: number;
}

export interface Setup {
  /** The moves from where the finder opens to the set-up, ending with the punishing side's entering move. */
  readonly line: readonly Uci[];
  /** The likely replies there that are mistakes, most played first. */
  readonly mistakes: readonly SetupMistake[];
  /** The chance the erring side's moves lead from the board to the position before the entering move. */
  readonly reach: number;
  /** The expected score where the lines end, less the higher of the board's and the before position's best-play score. */
  readonly payoff: number;
  /** The share of lines that end above that baseline. */
  readonly trapped: number;
  /** `payoff` ÷ `trapped`. */
  readonly gain: number;
  /** `reach` × `payoff`. */
  readonly score: number;
  /** The best-play score before the entering move, and what the entering move gives away beside the best. */
  readonly before: number;
  readonly entering: number;
}

export interface SetupInput {
  readonly start: string;
  readonly line: readonly Uci[];
  readonly side: Color;
  readonly answers: Answers;
  readonly limits?: Partial<Limits>;
}

export interface SetupResult {
  /** Set-ups with a payoff over `minPayoff`, best first. */
  readonly setups: readonly Setup[];
  /** The best-play score at the board. */
  readonly board?: number;
  readonly requests: readonly Request[];
}

/**
 * How the lines below a position end, under the punishing side's best
 * candidates: the summed share × score of lines that reach a concrete
 * advantage (`concrete`), the share of lines that don't, and those lines'
 * summed share × what the punishing side's own moves gave away on them. Each
 * concrete line's share and score is kept too, for how many end above a
 * baseline. It doesn't depend on the board, so set-ups share it.
 */
interface Outcome {
  readonly concrete: number;
  readonly open: number;
  readonly cost: number;
  readonly wins: readonly (readonly [share: number, score: number])[];
}

/** The outcome's expected score where an unconverted line counts at `base` less its costs. */
const valueAt = (o: Outcome, base: number) => o.concrete + o.open * base - o.cost;

const scaled = (o: Outcome, by: number, cost = 0): Outcome => ({
  concrete: o.concrete * by,
  open: o.open * by,
  cost: (o.cost + o.open * cost) * by,
  wins: o.wins.map(([share, score]) => [share * by, score] as const),
});

const sum = (outcomes: readonly Outcome[]): Outcome => ({
  concrete: outcomes.reduce((total, o) => total + o.concrete, 0),
  open: outcomes.reduce((total, o) => total + o.open, 0),
  cost: outcomes.reduce((total, o) => total + o.cost, 0),
  wins: outcomes.flatMap((o) => o.wins),
});

const won = (score: number): Outcome => ({ concrete: score, open: 0, cost: 0, wins: [[1, score]] });
const OPEN: Outcome = { concrete: 0, open: 1, cost: 0, wins: [] };

export function findSetups({ start, line, side, answers, limits: given }: SetupInput): SetupResult {
  const limits = { ...LIMITS, ...given };
  const requests: Request[] = [];
  const asked = new Set<string>();
  const ask = (kind: Request['kind'], node: Node) => {
    const id = `${kind} ${node.key}`;
    if (asked.has(id)) return;
    asked.add(id);
    requests.push({ kind, spot: { line: node.line, key: node.key } });
  };
  const sketch = (node: Node) => {
    const analysis = sketchOnly(answers.analysis(node));
    if (!analysis) ask('sketch', node);
    return analysis;
  };
  const full = (node: Node) => {
    const analysis = answers.analysis(node);
    if (isFinal(analysis)) return analysis;
    ask('full', node);
    return undefined;
  };
  const scoreOf = (analysis: Analysis) => scoreFor(analysis.lines[0].evaluation, side);

  /** The punishing side's candidates: Stockfish's top `ourMoves` kept at `gambitFloor` or more (the best always), each with what it gives away. */
  const candidates = (analysis: Analysis) => {
    const best = scoreOf(analysis);
    return analysis.lines.slice(0, limits.ourMoves).flatMap(({ uci, evaluation }, rank) => {
      const score = scoreFor(evaluation, side);
      return uci && (rank === 0 || score >= limits.gambitFloor)
        ? [{ uci, cost: Math.max(0, best - score) }]
        : [];
    });
  };

  /** The erring side's moves at `node` and their weights: each over the share floor, the rest of the games on its best move; only its best where the position is thin. */
  const erringMoves = (node: Node): (readonly [Uci, number])[] | undefined => {
    const replies = answers.replies(node);
    if (!replies) ask('replies', node);
    const analysis = sketch(node);
    if (!replies || !analysis) return undefined;
    const best = analysis.lines[0]?.uci;
    if (replies.thin) return best ? [[best, 1]] : [];
    const kept = Object.entries(replies.shares).filter(([, share]) => share >= limits.shareFloor);
    const rest = 1 - kept.reduce((total, [, share]) => total + share, 0);
    if (best && rest > 0) {
      const at = kept.findIndex(([uci]) => uci === best);
      if (at < 0) kept.push([best, rest]);
      else kept[at] = [best, kept[at][1] + rest];
    }
    const total = kept.reduce((sum, [, share]) => sum + share, 0);
    return kept.map(([uci, share]) => [uci, share / total] as const);
  };

  const outcomes = new Map<string, Outcome>();
  const ended = (node: Node) => {
    const result = resultAt(node);
    return result && won(scoreFor(resultEvaluation(result), side));
  };
  /** The punishing side to move at `node`, with `left` of its moves before an unconverted line ends; `chance` is the line's from the set-up. */
  const ours = (node: Node, left: number, chance: number): Outcome | undefined => {
    const id = `${node.key} ${left}`;
    const known = outcomes.get(id);
    if (known) return known;
    const over = ended(node);
    if (over) return over;
    const analysis = sketch(node);
    if (!analysis) return undefined;
    let outcome: Outcome | undefined;
    if (concrete(node, analysis)) outcome = won(scoreOf(analysis));
    else if (left === 0 || chance < limits.lineFloor) outcome = OPEN;
    else {
      const here = scoreOf(analysis);
      let pending = false;
      for (const { uci, cost } of candidates(analysis)) {
        const after = theirs(legalChild(node, uci, 0), left - 1, chance);
        if (!after) pending = true;
        else if (!pending) {
          const option = scaled(after, 1, cost);
          if (!outcome || valueAt(option, here) > valueAt(outcome, here)) outcome = option;
        }
      }
      if (pending) return undefined;
    }
    outcomes.set(id, outcome ?? OPEN);
    return outcome ?? OPEN;
  };
  const theirs = (node: Node, left: number, chance: number): Outcome | undefined => {
    const over = ended(node);
    if (over) return over;
    const moves = erringMoves(node);
    if (!moves) return undefined;
    if (!moves.length) return OPEN;
    const each = moves.map(([uci, weight]) => {
      const after = ours(legalChild(node, uci, 0), left, chance * weight);
      return after && scaled(after, weight);
    });
    return each.every((o) => o) ? sum(each as Outcome[]) : undefined;
  };
  /** A concrete advantage: the punishing side's forced mate on sight, else `obviouslyWon`. */
  const concrete = (node: Node, analysis: Analysis) =>
    (analysis.lines[0].evaluation.mate ?? 0) * (side === 'white' ? 1 : -1) > 0 ||
    obviouslyWon(node, analysis, { side, limits });

  // The walk: most reached first, the punishing side's candidates and the
  // erring side's replies over the share floor, to the reach floor and the ply cap.
  const opening = walkTo(start, line);
  if (!opening) throw new Error(`The start line isn't legal: ${start} ${line.join(' ')}`);
  const lastPly = line.length + limits.maxPlies;
  const frontier = new LikeliestFirst<Node>((node) => node.reach);
  frontier.push(opening);
  const visited = new Set<PositionKey>();
  const moves: Move[] = [];
  // Each set-up candidate: the position, and each move into it with what it gives away.
  const entered = new Map<PositionKey, { node: Node; ways: { from: Node; cost: number }[] }>();
  for (let node = frontier.pop(); node; node = frontier.pop()) {
    if (visited.has(node.key) || node.line.length > lastPly || resultAt(node)) continue;
    visited.add(node.key);
    if (node.pos.turn === side) {
      const analysis = sketch(node);
      for (const { uci, cost } of analysis ? candidates(analysis) : []) {
        const next = legalChild(node, uci, node.reach);
        moves.push({ from: node.key, to: next.key, share: 1, guided: false, chosen: true });
        const known = entered.get(next.key) ?? { node: next, ways: [] };
        known.ways.push({ from: node, cost });
        entered.set(next.key, known);
        frontier.push(next);
      }
      continue;
    }
    const replies = answers.replies(node);
    if (!replies) ask('replies', node);
    if (!replies || replies.thin) continue;
    for (const [uci, share] of Object.entries(replies.shares)) {
      if (share < limits.shareFloor) continue;
      const next = legalChild(node, uci, node.reach * share);
      moves.push({ from: node.key, to: next.key, share, guided: true, chosen: false });
      if (next.reach >= limits.reachFloor) frontier.push(next);
    }
  }

  const reach = reachOf(opening.key, moves, limits.maxPlies);
  const boardAnalysis = full(opening);
  const board = boardAnalysis && scoreOf(boardAnalysis);
  const setups: Setup[] = [];
  for (const { node, ways } of entered.values()) {
    const mistakes = likelyMistakes(node);
    if (!mistakes?.length || board === undefined) continue;
    // The row starts at the most reached move into it.
    const way = ways.reduce((most, w) =>
      reach(w.from.key, false) > reach(most.from.key, false) ? w : most,
    );
    const beforeAnalysis = full(way.from);
    const after = theirs(node, limits.setupMoves, 1);
    if (!beforeAnalysis || !after) continue;
    const before = scoreOf(beforeAnalysis);
    const base = Math.max(board, before);
    const outcome = scaled(after, 1, way.cost);
    const payoff = valueAt(outcome, before) - base;
    const trapped = outcome.wins.reduce(
      (total, [share, score]) => total + (score > base ? share : 0),
      0,
    );
    if (!trapped || payoff <= limits.minPayoff) continue;
    const setUp = reach(way.from.key, false);
    setups.push({
      line: [...way.from.line.slice(line.length), node.line.at(-1)!],
      mistakes,
      reach: setUp,
      payoff,
      trapped,
      gain: payoff / trapped,
      score: setUp * payoff,
      before,
      entering: way.cost,
    });
  }
  setups.sort((a, b) => b.score - a.score || a.line.join(' ').localeCompare(b.line.join(' ')));
  return { setups, board, requests };

  /** The replies at `node` over the share floor that are mistakes: screened with sketches, confirmed with full searches. */
  function likelyMistakes(node: Node): SetupMistake[] | undefined {
    const replies = answers.replies(node);
    const before = sketch(node);
    if (!replies || replies.thin || !before) return undefined;
    const found: SetupMistake[] = [];
    let pending = false;
    for (const [uci, share] of Object.entries(replies.shares)) {
      if (share < limits.shareFloor) continue;
      const next = legalChild(node, uci, 0);
      if (resultAt(next)) continue;
      const after = sketch(next);
      if (!after) {
        pending = true;
        continue;
      }
      const screened = moveLoss(before, after, uci, node.pos.turn);
      if (!screened || screened.loss < MISTAKE_LOSS) continue;
      const fullBefore = full(node);
      const fullAfter = full(next);
      if (!fullBefore || !fullAfter) {
        pending = true;
        continue;
      }
      const cost = moveLoss(fullBefore, fullAfter, uci, node.pos.turn)?.loss ?? 0;
      if (cost >= MISTAKE_LOSS) found.push({ uci, share, cost });
    }
    return pending ? undefined : found.sort((a, b) => b.share - a.share);
  }
}
