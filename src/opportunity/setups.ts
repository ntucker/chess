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
import { bestScore } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import type { PositionKey, SetupEnds, Uci } from '@/lesson/lesson';

import { rankBy } from './finder';
import { type Limits, LIMITS } from './limits';
import { linesFrom, type TheirTurn } from './lines';
import { boardCandidates, type Candidate, ourCandidates } from './setupCandidates';
import { confirmedMistakes, type SetupMistake, sketchedMistakes } from './setupMistakes';
import { SetupSearches } from './setupSearches';
import { type Answers, type Node, type Request, Walk } from './walk';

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

/** A punishing move into a set-up: the position it's played from and to, and what it gives away beside the best. */
interface Way {
  readonly from: Node;
  readonly to: Node;
  readonly uci: Uci;
  readonly cost: number;
}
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
   * away, in place of Stockfish's (`ourCandidates`): `measureSetup`'s one move.
   */
  candidatesAt?: (node: Node) => readonly Candidate[],
): WalkResult {
  const limits = { ...LIMITS, ...given };
  const searches = new SetupSearches({ side, answers, limits });
  const { context, requests } = searches;
  const { sketch, full } = context;
  const mistakesAt = (measure === 'full' ? confirmedMistakes : sketchedMistakes)(context);
  const linesAt = linesFrom(context, mistakesAt);
  // The walk: an estimate answers nearest first: fewest plies, then most reached (reach is under 1,
  // so it orders only within a ply). Most reached first, a likely line's deep positions kept the
  // set-ups one move away waiting (6.Qa4 Bd6's took 40 searches before any set-up showed).
  const walk = new Walk(start, line, context, (node) =>
    measure === 'full' ? node.reach : node.reach - node.line.length,
  );
  // Asked for first: every set-up's payoff counts from the board's score, so none shows without it.
  const boardAnalysis = measure === 'full' ? full(walk.opening) : sketch(walk.opening);
  const board = boardAnalysis && bestScore(boardAnalysis, side);
  // Each set-up candidate, by its position: each move into it with what it gives away.
  const entered = new Map<PositionKey, Way[]>();
  // Each set-up's lines as far as the answers go, measured or not (`measureSetup`'s `walked`).
  const walked = new Map<PositionKey, WalkedLines>();
  for (const node of walk) {
    if (searches.cut) break;
    if (node.pos.turn === side) {
      const board = node === walk.opening;
      const found = (candidatesAt ?? (board ? boardCandidates : ourCandidates))(node, context);
      if (board) searches.growFor(found.length);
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
    // A set-up's own searches are asked for as it comes off the frontier, in the frontier's order.
    if (entered.has(node.key)) mistakesAt(node, walk.gamesAt(node.key));
    for (const reply of replies ?? []) walk.follow(node, reply);
  }

  // Read off the guide (`onGuide` false), so whether a move is `guided` doesn't count.
  const reach = walk.reachOf();
  const setups = [...entered.values()].flatMap((ways) => setupAt(ways) ?? []);
  setups.sort(rankBy<Setup>(({ line }) => line));
  return { setups, board, requests, cut: searches.cut, walked };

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
    if (!node) return undefined;
    const mistakes = mistakesAt(node, walk.gamesAt(node.key));
    if (!mistakes?.length) return undefined;
    const way = kept.reduce((most, w) =>
      reach(w.from.key, false) > reach(most.from.key, false) ? w : most,
    );
    if (measure === 'estimate') return estimatedSetup(way, mistakes);
    const [beforeAnalysis, setupAnalysis] = [full(way.from), full(node)];
    const { lines, ends } = linesAt(node, walk.gamesAt(node.key));
    const defence = setupAnalysis?.lines[0]?.uci;
    walked.set(node.key, { lines, ...(defence && { defence }) });
    if (!beforeAnalysis || !setupAnalysis || !ends || board === undefined) return undefined;
    const scores = {
      setup: bestScore(setupAnalysis, side),
      before: bestScore(beforeAnalysis, side),
      board,
    };
    return setupOf(way, mistakes, {
      before: scores.before,
      entering: Math.max(0, scores.before - scores.setup),
      payoff: setupPayoff(ends, scores),
      trapped: setupTrapped(ends, scores),
      ends,
      lines,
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
    const before = bestScore(beforeAnalysis, side);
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
}
