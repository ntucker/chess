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
import { parseUci } from 'chessops/util';

import { INACCURACY_LOSS, MISTAKE_LOSS, type MoveLoss, moveLoss } from '@/analysis/quality';
import {
  type Analysis,
  finalOnly,
  forSide,
  resultEvaluation,
  scoreFor,
  sketchOnly,
} from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import type { PositionKey, SetupEnds, Uci } from '@/lesson/lesson';
import { thinBy } from '@/lesson/share';
import { materialGivenUp } from '@/review/exchange';

import { rankBy } from './finder';
import { GUIDE_MARGIN, type Limits, LIMITS } from './limits';
import { fullAnalysis, obviouslyWon } from './payoff';
import {
  type Answers,
  type Context,
  legalChild,
  type Node,
  punishingLoss,
  type Replies,
  repliesAt,
  type Request,
  requestLog,
  resultAt,
  Walk,
} from './walk';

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
  /**
   * The best-play score before the entering move, and what the entering move
   * gives away beside the best: by the full searches before and after it
   * where the lines are played out, else by the sketch's listing.
   */
  readonly before: number;
  readonly entering: number;
  /**
   * How its lines end, from which `payoff` and `trapped` follow for any
   * board (`setupPayoff`, `setupTrapped`): what the importer stores per band
   * (`SetupMeasure` in src/lesson/lesson.ts). Only `findSetups` plays the
   * lines out; an estimate has none.
   */
  readonly ends?: SetupEnds;
  /** The lines `ends` sums, as the walk plays them from the set-up. With `ends` only. */
  readonly lines?: TheirTurn;
}

/**
 * Where a walked line ends: the punishing side mates or has a forced mate
 * (`mate`), has another concrete advantage (`won`, `obviouslyWon`), or the
 * game ends another way (`over`), each with its score for the punishing
 * side; or the line stays open (`open`): out of moves (`Limits.setupMoves`),
 * rarer than `Limits.lineFloor`, or with no move to walk. The payoff counts an
 * open line at the set-up's best-play score less the punishing side's move
 * costs on it. A line whose answers are still missing is `pending`: only
 * `measureSetup`'s lines have one, until its set-up is measured.
 */
export type LineEnd =
  | { readonly kind: 'mate' | 'won' | 'over'; readonly score: number }
  | { readonly kind: 'open' }
  | { readonly kind: 'pending' };

/** The erring side to move on a walked line: each of its replies the walk plays, most played first, or where the line ends. */
export type TheirTurn = { readonly end: LineEnd } | { readonly replies: readonly LineReply[] };

/** A reply of the erring side's on a walked line, and the line after it. */
export interface LineReply {
  readonly uci: Uci;
  /** Its share of the band's games here; 0 where no one plays it, or too few games reach the position. */
  readonly share: number;
  /**
   * Its weight in the payoff, of the replies walked here: its share, and on
   * the best reply the games of every reply under `Limits.shareFloor` too.
   */
  readonly weight: number;
  /** What it gives away, where it is a mistake as a set-up's are judged (`SetupMistake`). */
  readonly cost?: number;
  readonly then: OurTurn;
}

/**
 * The punishing side to move on a walked line: the move the walk plays, with
 * what it gives away beside the best, or where the line ends; where it ends
 * in a concrete advantage, with the move that takes it: Stockfish's best,
 * never one picked by how often our side plays it.
 */
export type OurTurn =
  | { readonly end: LineEnd; readonly uci?: Uci }
  | { readonly uci: Uci; readonly cost: number; readonly then: TheirTurn };

/**
 * The best-play scores a set-up's payoff counts from, for the side that set it
 * up (a stored `LessonPosition.bestPlay` is White's: `1 - bestPlay` for
 * Black): at the set-up (`setup`), before the entering move (`before`), and at
 * the board the list runs from (`board`).
 */
export interface SetupScores {
  readonly setup: number;
  readonly before: number;
  readonly board: number;
}

/**
 * A set-up's payoff from `scores.board` (the Definition in
 * docs/plans/opportunities.md): the expected score where its lines end, a
 * line that turns concrete at its score and any other at the set-up's
 * best-play score less what our own moves gave away on it, over the higher
 * of the board's and the before position's best-play score. Example: won
 * 0.4 at 0.9 with cost 0.02, from a set-up at 0.35 and a board and before at
 * 0.5, pays 0.4 × 0.9 + 0.6 × (0.35 − 0.02) − 0.5 = 0.058.
 */
export const setupPayoff = ({ won, score, cost }: SetupEnds, scores: SetupScores) =>
  won * score + (1 - won) * (scores.setup - cost) - setupBaseline(scores);

/** What a set-up's payoff counts from: the higher of the board's and the before position's best-play score. */
const setupBaseline = ({ board, before }: Pick<SetupScores, 'board' | 'before'>) =>
  Math.max(board, before);

/**
 * A set-up's trapped share from `scores`: its concrete lines' share, counted
 * whole when their mean score clears the payoff's baseline (`setupBaseline`). The share
 * holds every line that reaches the game's end too, a draw or a loss among
 * them, so where those mix with wins it can overstate trapped (and
 * understate gain); their product is still the payoff.
 */
export const setupTrapped = (
  { won, score }: SetupEnds,
  scores: Pick<SetupScores, 'board' | 'before'>,
) => (score > setupBaseline(scores) ? won : 0);

/**
 * A set-up's payoff and trapped share with its gain (payoff ÷ trapped),
 * where it traps something and its payoff clears `minPayoff`: the rule the
 * finder and the lesson's list both keep set-ups by.
 */
export const setupWorth = (
  { payoff, trapped }: { readonly payoff: number; readonly trapped: number },
  minPayoff: number,
) => (!trapped || payoff <= minPayoff ? undefined : { payoff, trapped, gain: payoff / trapped });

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
  /** Whether the walk stopped at its sketch budget (`Limits.sketches`) with positions left to search. */
  readonly cut: boolean;
}

/**
 * How the lines below a position end, under the punishing side's best
 * candidates: the share of lines that reach a concrete advantage
 * (`concreteShare`) and their summed share × score (`concrete`), the share of
 * lines that don't, and those lines' summed share × what the punishing side's
 * own moves gave away on them. It doesn't depend on the board, so set-ups
 * share it.
 */
interface Outcome {
  readonly concrete: number;
  readonly concreteShare: number;
  readonly open: number;
  readonly cost: number;
}

/** `o`, the outcome from a set-up, as the means its payoff reads (`SetupEnds`). */
const endsOf = (o: Outcome): SetupEnds => ({
  won: o.concreteShare,
  score: o.concreteShare ? o.concrete / o.concreteShare : 0,
  cost: o.open ? o.cost / o.open : 0,
});

/** The outcome's expected score where an unconverted line counts at `base` less its costs. */
const valueAt = (o: Outcome, base: number) => o.concrete + o.open * base - o.cost;

const scaled = (o: Outcome, by: number, cost = 0): Outcome => ({
  concrete: o.concrete * by,
  open: o.open * by,
  cost: (o.cost + o.open * cost) * by,
  concreteShare: o.concreteShare * by,
});

const sum = (outcomes: readonly Outcome[]): Outcome => ({
  concrete: outcomes.reduce((total, o) => total + o.concrete, 0),
  open: outcomes.reduce((total, o) => total + o.open, 0),
  cost: outcomes.reduce((total, o) => total + o.cost, 0),
  concreteShare: outcomes.reduce((total, o) => total + o.concreteShare, 0),
});

/**
 * An outcome and the walked lines it sums. While answers below are missing
 * it has no outcome, and its lines stop where they are (`pending`).
 */
interface Walked<Turn> {
  readonly outcome?: Outcome;
  readonly turn: Turn;
}

/** A line that ends at `end`, its outcome read from it; `uci` takes a concrete advantage there. */
const leaf = (
  end: Exclude<LineEnd, { kind: 'pending' }>,
  uci?: Uci,
): Walked<{ end: LineEnd; uci?: Uci }> => ({
  outcome:
    end.kind === 'open'
      ? { concrete: 0, concreteShare: 0, open: 1, cost: 0 }
      : { concrete: end.score, concreteShare: 1, open: 0, cost: 0 },
  turn: { end, ...(uci && { uci }) },
});
const OPEN = leaf({ kind: 'open' });
/** A line whose answers are still missing: no outcome yet. */
const PENDING: Walked<{ end: LineEnd }> = { turn: { end: { kind: 'pending' } } };

/** A punishing move into a set-up: the position it's played from and to, and what it gives away beside the best. */
interface Way {
  readonly from: Node;
  readonly to: Node;
  readonly uci: Uci;
  readonly cost: number;
}
/**
 * The loss by sketches that sends a reply on to a full search to confirm a
 * mistake: under `MISTAKE_LOSS`, since a sketch misjudges by a few points
 * (6.Qa4 Bd6 7.Bg3 Ne4 8.Ba6 O-O: under 10 by the sketch, 16.6 by the full search).
 */
const SCREEN_LOSS = 0.7 * MISTAKE_LOSS;
/**
 * The set-ups from `input`'s position, each measured to the end of its lines:
 * its payoff plays the lines on to a concrete advantage (`setupMoves`), and
 * full searches confirm its mistakes.
 */
export const findSetups = (input: SetupInput): SetupResult =>
  withoutWalked(setupsFrom(input, 'full'));

/**
 * The set-ups from `input`'s position, estimated from sketches alone, for a
 * list that must answer in seconds: a set-up's payoff is what its likely
 * mistakes give away, weighted by how often each is played, less what the
 * entering move and the moves before it gave away. On the 6.Qa4 London and
 * the Stafford, reach × that estimate correlates 0.96 and 0.90 with the full
 * score, with the same top two. The searches it asks for come nearest first
 * (fewest plies, then most reached), after the board's, so a host answering
 * them in order finds the closest set-ups first.
 */
export const estimateSetups = (input: SetupInput): SetupResult =>
  withoutWalked(setupsFrom(input, 'estimate'));

/** A walk's result without the lines only `measureSetup` reads. */
const withoutWalked = ({ walked: _, ...rest }: WalkResult): SetupResult => rest;

/** A set-up's lines as far as the answers go (`pending` where they stop), and its best defence once searched. */
export interface WalkedLines {
  readonly lines: TheirTurn;
  /** The first move of the set-up's full search, its best defence, which the lines may not walk. */
  readonly defence?: Uci;
}

/** What a walk finds, with each set-up's lines it walked, measured or not. */
interface WalkResult extends SetupResult {
  readonly walked: ReadonlyMap<PositionKey, WalkedLines>;
}

/**
 * The set-up `input.line`'s last move enters, measured as `findSetups`
 * measures one, from the position before that move: the move counts as the
 * punishing side's only candidate there, whether or not Stockfish lists it
 * (a guide's move). None where no reply the band plays often there is a
 * mistake, or while answers are missing (`requests`). Its payoff counts from
 * the position before the move, the importer's floor. Until it is measured,
 * `walked` holds its lines as far as the answers go, once its mistakes are
 * judged, so a screen can show them filling in; measured, the set-up's own.
 */
export function measureSetup(input: SetupInput): {
  readonly setup?: Setup;
  readonly walked?: WalkedLines;
  readonly requests: readonly Request[];
} {
  const entering = input.line.at(-1);
  if (entering === undefined) throw new Error('A set-up is entered by a move');
  const { setups, requests, walked } = setupsFrom(
    {
      ...input,
      line: input.line.slice(0, -1),
      // The set-up alone, kept whatever its payoff, so a band where it pays nothing still measures.
      limits: { ...input.limits, maxPlies: 1, minPayoff: -Infinity },
    },
    'full',
    // Its cost is read from the full searches at the set-up (`setupAt`).
    () => [{ uci: entering, cost: 0 }],
  );
  // The one set-up its single move enters: the walk goes one ply.
  const [atSetup] = walked.values();
  return { setup: setups.find(({ line }) => line[0] === entering), walked: atSetup, requests };
}

function setupsFrom(
  { start, line, side, answers, limits: given }: SetupInput,
  measure: 'full' | 'estimate',
  /**
   * The punishing side's candidates at a position, each with what it gives
   * away, in place of Stockfish's (`candidates`): `measureSetup`'s one move.
   */
  candidatesAt?: (node: Node) => readonly Candidate[],
): WalkResult {
  const limits = { ...LIMITS, ...given };
  const { requests, ask: log } = requestLog();
  // The positions sketched so far, in the walk's order. The walk ends at the first one past the
  // budget (`cut`): from there it asks for nothing, so a cut run ends as soon as what it asked
  // for arrives.
  const sketched = new Set<PositionKey>();
  // `Limits.sketches`, grown once the board's candidates are known.
  let budget = limits.sketches;
  let cut = false;
  const ask: typeof log = (...request) => {
    if (!cut) log(...request);
  };
  const context: Context = { side, answers, limits, ask };
  /** Whether `node` is the board, where the punishing side moves. */
  const atBoard = (node: Node) => node.line.length === line.length && node.pos.turn === side;
  /**
   * `node`'s analysis, once it is at least a sketch (`sketchOnly`, which
   * admits a final analysis too): the host's deepest (`Answers.analysis`).
   * Once a 'full' request is answered (a set-up, a mistake confirmed at any
   * depth), its search replaces the sketch, and the walk's moves and ends
   * read it. By default the punishing side's positions rank its candidates
   * (`ourMoves`), the erring side's as the host does; a sketch ranking more
   * than the host's search is a search of its own, which no full search
   * replaces.
   */
  const sketch = (node: Node, ranks = node.pos.turn === side ? limits.ourMoves : undefined) => {
    if (!sketched.has(node.key)) {
      if (sketched.size >= budget) {
        cut = true;
        return undefined;
      }
      sketched.add(node.key);
    }
    const analysis = sketchOnly(answers.analysis(node, ranks));
    if (!analysis) ask('sketch', node, ranks);
    return analysis;
  };
  const full = (node: Node) => fullAnalysis(node, context);
  /** What a move `analysis` lists gives away beside its best, for the punishing side. */
  const costOf = (analysis: Analysis, uci: Uci) => moveLoss(analysis, undefined, uci, side)!.loss;
  const scoreOf = (analysis: Analysis) => scoreFor(analysis.lines[0].evaluation, side);
  /** Stockfish's top `ourMoves` lines in `analysis`: the punishing side's own candidates. */
  const topLines = (analysis: Analysis) => analysis.lines.slice(0, limits.ourMoves);
  /** The moves `analysis` lists, best first. */
  const movesOf = (analysis: Analysis | undefined): Uci[] =>
    (analysis?.lines ?? []).flatMap(({ uci }) => uci ?? []);

  /**
   * Whether the punishing side's `uci` at `node` is worth trying, by what it
   * gives away beside the best (`loss`) and the evaluation that judges it: a
   * good move (under the inaccuracy limit, `INACCURACY_LOSS`), or a sacrifice
   * (it gives up a piece, `materialGivenUp`) that keeps the score at
   * `gambitFloor` or more. A worse move that sacrifices nothing sets no trap
   * worth its cost.
   */
  const worthTrying = (node: Node, uci: Uci, { loss, evaluation }: MoveLoss) => {
    if (loss < INACCURACY_LOSS) return true;
    const move = parseUci(uci);
    return (
      scoreFor(evaluation, side) >= limits.gambitFloor &&
      !!move &&
      'from' in move &&
      materialGivenUp(node.pos, move) > 0
    );
  };

  /** `uci` as a candidate where it is judged (`judged`) and is the best (`best`) or worth trying. */
  const asCandidate = (
    node: Node,
    uci: Uci,
    judged: MoveLoss | undefined,
    best = false,
  ): Candidate[] =>
    judged && (best || worthTrying(node, uci, judged)) ? [{ uci, cost: judged.loss }] : [];

  /**
   * The punishing side's candidates at `node`, each with what it gives away
   * beside the best: of Stockfish's top `ourMoves`, the best and those worth
   * trying (`worthTrying`).
   */
  const candidates = (node: Node, analysis: Analysis) =>
    topLines(analysis).flatMap(({ uci }, rank) => {
      if (!uci) return [];
      return asCandidate(node, uci, moveLoss(analysis, undefined, uci, side), rank === 0);
    });

  /**
   * Patricia's top `patriciaMoves` at the board, where the punishing side
   * moves, once its search is final; none elsewhere. Asked for beside
   * Stockfish's search there, since it runs on its own engine.
   */
  const patriciaMoves = (node: Node): Uci[] => {
    if (!limits.patriciaMoves || !answers.patricia || !atBoard(node)) return [];
    const found = finalOnly(answers.patricia(node, limits.patriciaMoves));
    if (!found) ask('patricia', node, limits.patriciaMoves);
    return movesOf(found);
  };

  /**
   * Of `moves`, those not in Stockfish's top `ourMoves` at `node`, each a
   * candidate where it is worth trying (`worthTrying`): judged by `analysis`
   * where it lists the move, else by a sketch after it.
   */
  const otherCandidates = (node: Node, analysis: Analysis, moves: readonly Uci[]) => {
    const named = movesOf(analysis);
    const top = topLines(analysis).map(({ uci }) => uci);
    return moves
      .filter((uci) => !top.includes(uci))
      .flatMap((uci) => {
        if (named.includes(uci))
          return asCandidate(node, uci, moveLoss(analysis, undefined, uci, side));
        const after = sketch(legalChild(node, uci, 0));
        return asCandidate(node, uci, after && moveLoss(analysis, after, uci, side));
      });
  };

  /**
   * The moves to try at the board besides Stockfish's top `ourMoves`: its top
   * `boardMoves`, from a search ranking that many, and Patricia's
   * (`patriciaMoves`); none elsewhere. The wider search only names them: each
   * is judged against the board's own sketch (`otherCandidates`), since
   * ranking more moves to the same depth moves the best one's evaluation, and
   * with it every loss (from the Italian board, 4.c3 0.23 pawns with 3 lines,
   * 0.43 with 5).
   */
  const boardOthers = (node: Node): Uci[] => {
    if (!atBoard(node)) return [];
    const wide = limits.boardMoves > limits.ourMoves ? sketch(node, limits.boardMoves) : undefined;
    return [...new Set([...movesOf(wide), ...patriciaMoves(node)])];
  };

  /** The candidates at `node`, once it is sketched: Stockfish's, then the board's others (`boardOthers`). */
  const sketchedCandidates = (node: Node): Candidate[] => {
    // Asked first, so Patricia searches beside Stockfish.
    const others = boardOthers(node);
    const analysis = sketch(node);
    return analysis
      ? [...candidates(node, analysis), ...otherCandidates(node, analysis, others)]
      : [];
  };

  /** Past the entering move: the moves the walk tries (`triedMoves`), each with what it gives away. */
  const bestMoves = (node: Node, analysis: Analysis) =>
    triedMoves(analysis, answers.guideMoves?.(node) ?? []).map((uci) => ({
      uci,
      cost: costOf(analysis, uci),
    }));

  /**
   * The erring side's moves at `node` and their weights, each with a bound on
   * the games after it: each over the share floor, the rest of the games on
   * its best move. The replies are the counts, or Maia's estimate where too
   * few games reach `node` (`repliesAt`, which `games` bounds); only its best
   * where the position is thin and the source has no estimate. `counted`
   * holds the replies, unless the position is thin.
   */
  const erringMoves = (
    node: Node,
    games: number | undefined,
  ):
    | {
        readonly moves: readonly (readonly [Uci, number, number | undefined])[];
        readonly counted?: Replies;
      }
    | undefined => {
    const replies = repliesAt(node, games, context);
    const analysis = sketch(node);
    if (!replies || !analysis) return undefined;
    const best = analysis.lines[0]?.uci;
    // A thin position's own count bounds the games after it, so the walk asks nothing further down.
    if (replies.thin) return { moves: best ? [[best, 1, replies.games]] : [] };
    const kept = Object.entries(replies.shares).filter(([, share]) => share >= limits.shareFloor);
    const after = (share: number) => replies.games && replies.games * share;
    const rest = 1 - kept.reduce((total, [, share]) => total + share, 0);
    const weighted: [Uci, number, number | undefined][] = kept.map(([uci, share]) => [
      uci,
      share,
      after(share),
    ]);
    if (best && rest > 0) {
      const at = weighted.findIndex(([uci]) => uci === best);
      const played = replies.shares[best] ?? 0;
      if (at < 0) weighted.push([best, rest, after(played)]);
      else weighted[at] = [best, weighted[at][1] + rest, weighted[at][2]];
    }
    const total = weighted.reduce((sum, [, share]) => sum + share, 0);
    return {
      moves: weighted.map(([uci, share, bound]) => [uci, share / total, bound] as const),
      counted: replies,
    };
  };

  const outcomes = new Map<string, Walked<OurTurn>>();
  /** Where the game ends at `node`: mate where the punishing side gave it. */
  const ended = (node: Node) => {
    const result = resultAt(node);
    if (!result) return undefined;
    const score = scoreFor(resultEvaluation(result), side);
    return leaf({ kind: result.winner === side ? 'mate' : 'over', score });
  };
  /**
   * The punishing side to move at `node`, with `left` of its moves before an
   * unconverted line ends; `chance` is the line's from the set-up, and `games`
   * a bound on the games reaching it. It plays its best move (and the guide's):
   * measured on the London's 6.Qa4 and the Stafford, a worse candidate never
   * won the comparison past the entering move. Kept per position, moves left,
   * thinness and chance, so set-ups share it where their lines meet; the
   * chance is exact, since a line's cut at `lineFloor` depends on it and a
   * set-up must not get a result another computed at a different chance.
   */
  const ours = (
    node: Node,
    left: number,
    chance: number,
    games: number | undefined,
  ): Walked<OurTurn> => {
    const id = `${node.key} ${left} ${thinBy(games)} ${chance}`;
    let known = outcomes.get(id);
    if (!known) outcomes.set(id, (known = outcomeOf(node, left, chance, games)));
    return known;
  };
  const outcomeOf = (
    node: Node,
    left: number,
    chance: number,
    games: number | undefined,
  ): Walked<OurTurn> => {
    const over = ended(node);
    if (over) return over;
    const analysis = sketch(node);
    if (!analysis) return PENDING;
    const kind = concreteEnd(node, analysis);
    if (kind) return leaf({ kind, score: scoreOf(analysis) }, analysis.lines[0].uci);
    if (left === 0 || chance < limits.lineFloor) return OPEN;
    const here = scoreOf(analysis);
    const tried = bestMoves(node, analysis).map(({ uci, cost }) => ({
      uci,
      cost,
      after: theirs(legalChild(node, uci, 0), left - 1, chance, games),
    }));
    if (!tried.length) return OPEN;
    // The move is settled once every tried move's lines are measured, or where only one is tried.
    if (tried.some(({ after }) => !after.outcome)) {
      if (tried.length > 1) return PENDING;
      const [{ uci, cost, after }] = tried;
      return { turn: { uci, cost, then: after.turn } };
    }
    // A move's costs count on its unconverted lines only.
    const worth = ({ after: { outcome }, cost }: (typeof tried)[number]) =>
      valueAt(outcome!, here) - outcome!.open * cost;
    const best = tried.reduce((most, move) => (worth(move) > worth(most) ? move : most));
    // The guide's move stays unless another does `GUIDE_MARGIN` better.
    const guide = tried.find(({ uci }) => uci === answers.guideMoves?.(node)?.[0]);
    const { after, uci, cost } = guide && worth(best) - worth(guide) < GUIDE_MARGIN ? guide : best;
    return { outcome: scaled(after.outcome!, 1, cost), turn: { uci, cost, then: after.turn } };
  };
  const theirs = (
    node: Node,
    left: number,
    chance: number,
    games: number | undefined,
  ): Walked<TheirTurn> => {
    const over = ended(node);
    if (over) return over;
    const erring = erringMoves(node, games);
    if (!erring) return PENDING;
    const { moves, counted } = erring;
    if (!moves.length) return OPEN;
    // Judged as a set-up's mistakes are, so the payoff waits on their full searches too; a thin
    // position walks only its best move.
    const mistakes = counted ? mistakesAt(node, games) : [];
    // Every reply is walked even before its mistakes are judged, so a round asks for all it can.
    const repliesWalked = moves.map(([uci, weight, bound]) => {
      const after = ours(legalChild(node, uci, 0), left, chance * weight, bound);
      const cost = mistakes?.find((mistake) => mistake.uci === uci)?.cost;
      const reply: LineReply = {
        uci,
        share: counted?.shares[uci] ?? 0,
        weight,
        ...(cost !== undefined && { cost }),
        then: after.turn,
      };
      return { reply, outcome: after.outcome && scaled(after.outcome, weight) };
    });
    if (!mistakes) return PENDING;
    const knownOutcomes = repliesWalked.flatMap(({ outcome }) => outcome ?? []);
    return {
      ...(knownOutcomes.length === repliesWalked.length && { outcome: sum(knownOutcomes) }),
      turn: {
        replies: repliesWalked.map(({ reply }) => reply).sort((a, b) => b.share - a.share),
      },
    };
  };
  /** How the line ends at `node` if the punishing side has a concrete advantage: a forced mate on sight, else `obviouslyWon`. */
  const concreteEnd = (node: Node, analysis: Analysis) =>
    forSide(analysis.lines[0].evaluation.mate ?? 0, side) > 0
      ? ('mate' as const)
      : obviouslyWon(node, analysis, context)
        ? ('won' as const)
        : undefined;

  // The walk: an estimate answers nearest first: fewest plies, then most reached (reach is under 1,
  // so it orders only within a ply). Most reached first, a likely line's deep positions kept the
  // set-ups one move away waiting (6.Qa4 Bd6's took 40 searches before any set-up showed).
  const walk = new Walk(start, line, context, (node) =>
    measure === 'full' ? node.reach : node.reach - node.line.length,
  );
  // Asked for first: every set-up's payoff counts from the board's score, so none shows without it.
  const boardAnalysis = measure === 'full' ? full(walk.opening) : sketch(walk.opening);
  const board = boardAnalysis && scoreOf(boardAnalysis);
  // Each set-up candidate, by its position: each move into it with what it gives away.
  const entered = new Map<PositionKey, Way[]>();
  const mistakesFound = new Map<string, SetupMistake[] | undefined>();
  // Each set-up's lines as far as the answers go, measured or not (`measureSetup`'s `walked`).
  const walked = new Map<PositionKey, WalkedLines>();
  for (const node of walk) {
    if (cut) break;
    if (node.pos.turn === side) {
      const found = candidatesAt ? candidatesAt(node) : sketchedCandidates(node);
      // Each first move past `ourMoves` adds a first move's share of the budget (`Limits.sketches`).
      if (atBoard(node))
        budget = limits.sketches * Math.max(1, found.length / Math.max(1, limits.ourMoves));
      for (const { uci, cost } of found) {
        const next = walk.play(node, uci, false);
        const ways = entered.get(next.key) ?? [];
        // Played again from a position walked again after a lift: the new way replaces the old.
        const way = { from: node, to: next, uci, cost };
        const again = ways.findIndex(({ from }) => from.key === node.key);
        if (again < 0) ways.push(way);
        else ways[again] = way;
        entered.set(next.key, ways);
      }
      continue;
    }
    const replies = walk.replies(node);
    if (replies === 'thin') continue;
    // A set-up's own searches are asked for as it comes off the frontier, in the frontier's order.
    if (entered.has(node.key)) mistakesAt(node);
    for (const reply of replies ?? []) walk.follow(node, reply);
  }

  // Read off the guide (`onGuide` false), so whether a move is `guided` doesn't count.
  const reach = walk.reachOf();
  const setups = [...entered.values()].flatMap((ways) => setupAt(ways) ?? []);
  setups.sort(rankBy<Setup>(({ line }) => line));
  return { setups, board, requests, cut, walked };

  /**
   * The set-up at the position `ways` enter, if a likely reply there is a
   * mistake and its payoff clears `minPayoff`; undefined too while answers
   * are missing. The row starts at the most reached way in. A full measure
   * also records the lines it walked there in `walked`, measured or not.
   */
  function setupAt(ways: readonly Way[]): Setup | undefined {
    // Only the ways the walk still holds: a lift may have forgotten the rest (`Walk.holds`).
    // The node is the first held way's: ways stay in the order their from-positions were first recorded.
    const kept = ways.filter(({ to }) => walk.holds(to));
    const node = kept[0]?.to;
    if (!node || walk.endedThin(node.key)) return undefined;
    const mistakes = mistakesAt(node);
    if (!mistakes?.length) return undefined;
    const way = kept.reduce((most, w) =>
      reach(w.from.key, false) > reach(most.from.key, false) ? w : most,
    );
    if (measure === 'estimate') return estimatedSetup(way, mistakes);
    const [beforeAnalysis, setupAnalysis] = [full(way.from), full(node)];
    const after = theirs(node, limits.setupMoves, 1, walk.gamesAt(node.key));
    const defence = setupAnalysis?.lines[0]?.uci;
    walked.set(node.key, { lines: after.turn, ...(defence && { defence }) });
    if (!beforeAnalysis || !setupAnalysis || !after.outcome || board === undefined)
      return undefined;
    const ends = endsOf(after.outcome);
    const scores = { setup: scoreOf(setupAnalysis), before: scoreOf(beforeAnalysis), board };
    return setupOf(way, mistakes, {
      before: scores.before,
      entering: Math.max(0, scores.before - scores.setup),
      payoff: setupPayoff(ends, scores),
      trapped: setupTrapped(ends, scores),
      ends,
      lines: after.turn,
    });
  }

  /**
   * A set-up's numbers from its likely mistakes alone (`estimateSetups`):
   * the score before the entering move, less what it gave away, plus each
   * mistake's cost at its share, over the higher of the board's score and
   * the score before. Only the mistakes count as trapped lines.
   */
  function estimatedSetup(way: Way, mistakes: readonly SetupMistake[]) {
    const beforeAnalysis = sketch(way.from);
    if (!beforeAnalysis || board === undefined) return undefined;
    const before = scoreOf(beforeAnalysis);
    const gained = mistakes.reduce((total, { share, cost }) => total + share * cost, 0);
    const payoff = before - way.cost + gained - setupBaseline({ board, before });
    const trapped = mistakes.reduce((total, { share }) => total + share, 0);
    return setupOf(way, mistakes, { before, payoff, trapped });
  }

  /** The set-up entered by `way`, from its measured numbers, if its payoff clears `minPayoff`. */
  function setupOf(
    way: Way,
    mistakes: readonly SetupMistake[],
    {
      before,
      payoff,
      trapped,
      ends,
      lines,
      entering = way.cost,
    }: Pick<Setup, 'before' | 'payoff' | 'trapped' | 'ends' | 'lines'> & {
      readonly entering?: number;
    },
  ): Setup | undefined {
    const worth = setupWorth({ payoff, trapped }, limits.minPayoff);
    if (!worth) return undefined;
    const setUp = reach(way.from.key, false);
    return {
      line: [...way.from.line.slice(line.length), way.uci],
      mistakes,
      reach: setUp,
      ...worth,
      score: setUp * payoff,
      before,
      entering,
      ...(ends && { ends, lines }),
    };
  }

  /**
   * `likelyMistakes` at `node`, `games` the bound on the games reaching it:
   * the walk's (`Walk.gamesAt`), or a payoff line's own along the line, as
   * `erringMoves` reads it, so a line past a thin position asks only Maia.
   * Worked out once a call for its thinness: once another way in lifts its
   * games, they are judged again from the counts in place of Maia's estimate.
   */
  function mistakesAt(node: Node, games = walk.gamesAt(node.key)) {
    const id = `${node.key} ${thinBy(games)}`;
    if (!mistakesFound.has(id)) mistakesFound.set(id, likelyMistakes(node, games));
    return mistakesFound.get(id);
  }

  /**
   * The replies at `node` over the share floor that are mistakes: screened
   * with sketches, confirmed with full searches (an estimate takes the
   * sketches' word). A search's own lines settle a
   * reply they list, so only the replies they don't list need a search of
   * their own; and one ranked below a listed mistake is a mistake too.
   */
  function likelyMistakes(node: Node, games: number | undefined): SetupMistake[] | undefined {
    const replies = repliesAt(node, games, context);
    if (replies?.thin) return undefined;
    const before = sketch(node);
    if (!replies || !before) return undefined;
    const mover = node.pos.turn;
    const found: SetupMistake[] = [];
    let pending = false;
    for (const [uci, share] of Object.entries(replies.shares)) {
      if (share < limits.shareFloor) continue;
      const next = legalChild(node, uci, 0);
      if (resultAt(next)) continue;
      // An estimate keeps what it screens with, so it reads a loss the lines only bound from the reply's own sketch.
      const settled =
        measure === 'full' ? listedLoss(before, uci, mover) : listed(before, uci, mover);
      const screened = settled ?? lossAfter(before, sketch(next), uci, mover);
      if (screened === undefined) pending = true;
      if (screened === undefined || screened < SCREEN_LOSS) continue;
      if (measure === 'estimate') {
        if (screened >= MISTAKE_LOSS) found.push({ uci, share, cost: screened });
        continue;
      }
      const fullBefore = full(node);
      const confirmed =
        fullBefore && punishingLoss(node, fullBefore, uci, { ...context, side: mover });
      if (!fullBefore || confirmed === 'pending') pending = true;
      else if (confirmed && confirmed.loss >= MISTAKE_LOSS)
        found.push({ uci, share, cost: confirmed.loss });
    }
    return pending ? undefined : found.sort((a, b) => b.share - a.share);
  }
}

/** A move of the punishing side's, with what it gives away beside the best. */
interface Candidate {
  readonly uci: Uci;
  readonly cost: number;
}

/** The punishing side's moves the payoff walk tries past the entering move: Stockfish's best, and the guide's moves it lists. */
const triedMoves = (analysis: Analysis, guide: readonly Uci[]): Uci[] =>
  analysis.lines.flatMap(({ uci }, rank) =>
    uci && (rank === 0 || guide.includes(uci)) ? [uci] : [],
  );

/**
 * A move that punishes the mistake that led to `cue`, of those the payoff
 * walk tries there (`triedMoves`): the guide's first, else Stockfish's best.
 * Undefined until `cue` is searched, which the walk does for every mistake
 * of a set-up it measures.
 */
export function punishingReply(answers: Answers, cue: Node): Uci | undefined {
  const analysis = answers.analysis(cue);
  if (!analysis) return undefined;
  const guide = answers.guideMoves?.(cue) ?? [];
  const tried = triedMoves(analysis, guide);
  return guide.find((uci) => tried.includes(uci)) ?? tried[0];
}

/**
 * What `uci` gives away by `before`'s lines alone, where they settle it: the
 * line's own loss where they list it, else the last listed move's loss when
 * that already passes the screen, since Stockfish ranks an unlisted move lower.
 */
function listedLoss(before: Analysis, uci: Uci, mover: Color): number | undefined {
  const own = listed(before, uci, mover);
  if (own !== undefined) return own;
  const last = before.lines.at(-1)?.uci;
  const lowest = last && moveLoss(before, undefined, last, mover);
  return lowest && lowest.loss >= SCREEN_LOSS ? lowest.loss : undefined;
}

/** What `uci` gives away by `before`'s own line for it, if it lists one. */
const listed = (before: Analysis, uci: Uci, mover: Color) =>
  moveLoss(before, undefined, uci, mover)?.loss;

const lossAfter = (before: Analysis, after: Analysis | undefined, uci: Uci, mover: Color) =>
  after && moveLoss(before, after, uci, mover)?.loss;
