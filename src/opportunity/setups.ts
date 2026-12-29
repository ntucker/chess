/**
 * Set-up opportunities, by the Definition in docs/plans/opportunities.md: a
 * set-up is a position one of the punishing side's moves enters where a reply
 * the band plays `shareFloor` or more is a mistake, and it ranks by reach ×
 * payoff. Only the erring side's moves carry chances: the punishing side's
 * route is its choice, so each of its candidates counts as certain.
 *
 * Like `findOpportunities`, each finder here is a pure function of the
 * answers so far that returns the requests still missing; the host answers
 * them and calls again, so the order it asks in is part of what it does. One
 * call is one run: its searches and their budget (`SetupSearches`), the walk
 * that enters positions (`walkSetups`), their likely mistakes
 * (`setupMistakes.ts`), and the lines from them (`linesFrom`). Not built yet:
 * the cap at the set-up a concession entered, and the guide's moves as
 * candidates where Stockfish doesn't list them.
 */
import { type Analysis, bestScore } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import type { PositionKey, SetupEnds, Uci } from '@/lesson/lesson';
import { playedOnce } from '@/lesson/share';

import { setupsBestFirst } from './finder';
import { type Limits, LIMITS } from './limits';
import { linesFrom, type TheirTurn } from './lines';
import { fullAnalysis } from './payoff';
import {
  confirmedMistakes,
  type MistakesAt,
  type SetupMistake,
  sketchedMistakes,
} from './setupMistakes';
import { type SetupContext, SetupSearches } from './setupSearches';
import { type Entry, type WayIn, walkSetups } from './setupWalk';
import {
  type Answers,
  legalChild,
  type Node,
  openingAt,
  type Request,
  requestId,
  resultAt,
} from './walk';

export interface Setup {
  /** The moves from where the finder opens to the set-up, ending with the punishing side's entering move. */
  readonly line: readonly Uci[];
  /** The likely replies there that are mistakes, most played first. */
  readonly mistakes: readonly SetupMistake[];
  /** The chance the erring side's moves lead from the board to the position before the entering move. */
  readonly reach: number;
  /** `reach` rests on a move the person whose games it counts played in one of them, who may not repeat it. */
  readonly reachOnce?: true;
  /** The expected score where the lines end, less the higher of the board's and the before position's best-play score. */
  readonly payoff: number;
  /** The share of lines that end above that baseline. */
  readonly trapped: number;
  /** `trapped` rests on a move that person played in one game. */
  readonly trappedOnce?: true;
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
   * (`SetupMeasure` in src/lesson/lesson.ts). An estimate, which doesn't
   * play the lines out, has none.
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

/** A set-up's lines as far as the answers go, and its best defence once searched. */
export interface WalkedLines {
  readonly lines: TheirTurn;
  /** The first move of the set-up's full search, its best defence, which the lines may not walk. */
  readonly defence?: Uci;
}

/**
 * The set-ups from `input`'s position, each measured to the end of its lines:
 * its payoff plays the lines on to a concrete advantage (`setupMoves`), and
 * full searches confirm its mistakes.
 */
export function findSetups(input: SetupInput): SetupResult {
  const searches = searchesFor(input);
  const { context } = searches;
  // Asked for first: every set-up's payoff counts from the board's score, so none shows without it.
  const board = scoreIn(fullAnalysis(openingAt(input.start, input.line), context), context);
  const mistakesAt = confirmedMistakes(context);
  const entries = walkSetups(input, searches, mistakesAt);
  const measure = measuring(context, mistakesAt, board);
  const setups = entries.flatMap((entry) => measure(entry).setup ?? []);
  return { setups: setups.sort(setupsBestFirst), board, ...searches.asked() };
}

/**
 * The set-ups from `input`'s position, estimated from sketches alone, for a
 * list that must answer in seconds: a set-up's payoff is what its likely
 * mistakes give away, weighted by how often each is played, less what the
 * entering move and the moves before it gave away. On the 6.Qa4 London and
 * the Stafford, reach × that estimate correlates 0.96 and 0.90 with the full
 * score, with the same top two. It walks nearest first (fewest plies, then
 * most reached), after the board, and asks for what judges the moves at each
 * position as it comes to it, so a host answering in order finds the closest
 * set-ups first.
 *
 * With `Limits.sacrifices` it walks twice, each walk with the whole sketch
 * budget: with the sacrifices and without. A sacrifice's positions can
 * then take searches but no place from the others, so every set-up found
 * without them stays, at its score there or a better one. The two walks share
 * most of their searches, and the one with the sacrifices asks first, so
 * those show in their turn and the other asks only for what they crowded out.
 * Where they reach a position by different lines, each asks by its own: the
 * app keeps its answers by line, and one line's can fail.
 */
export function estimateSetups(input: SetupInput): SetupResult {
  const usual = estimatedWalk({ ...input, limits: { ...input.limits, sacrifices: 0 } });
  const { sacrifices } = { ...LIMITS, ...input.limits };
  const walks = sacrifices ? [estimatedWalk(input), usual] : [usual];
  const requests = new Map(
    walks
      .flatMap((walk) => walk.requests)
      .map((request) => [`${requestId(request)} ${request.spot.line.join(' ')}`, request]),
  );
  const best = new Map<PositionKey, Setup>();
  for (const [key, setup] of walks.flatMap((walk) => walk.found)) {
    const kept = best.get(key);
    if (!kept || setupsBestFirst(setup, kept) < 0) best.set(key, setup);
  }
  return {
    setups: [...best.values()].sort(setupsBestFirst),
    board: usual.board,
    requests: [...requests.values()],
    cut: walks.some(({ cut }) => cut),
  };
}

/** One walk of `estimateSetups`: what it asked for, and each set-up it found by the position it enters. */
function estimatedWalk(input: SetupInput) {
  const searches = searchesFor(input);
  const { context } = searches;
  // Asked for first, as `findSetups` does.
  const board = scoreIn(context.sketch(openingAt(input.start, input.line)), context);
  const mistakesAt = sketchedMistakes(context);
  // Reach is under 1, so it orders only within a ply. Most reached first, a likely line's deep positions
  // kept the set-ups one move away waiting (6.Qa4 Bd6's took 40 searches before any set-up showed).
  const nearest = (node: Node) => node.reach - node.line.length;
  const entries = walkSetups(input, searches, mistakesAt, nearest);
  const found = entries.flatMap((entry): [PositionKey, Setup][] => {
    const setup = estimatedSetup(entry, mistakesAt(entry.to, entry.games), board, context);
    return setup ? [[entry.to.key, setup]] : [];
  });
  return { found, board, ...searches.asked() };
}

/**
 * The set-up `input.line`'s last move enters, measured as `findSetups`
 * measures one, from the position before that move: the move counts whether
 * or not Stockfish lists it (a guide's move). None where no reply the band
 * plays often there is a mistake, where its lines trap nothing
 * (`setupTrapped`), where the move isn't `input.side`'s to play or the game is
 * over before it, or while answers are missing, when it isn't `whole`. Its
 * payoff counts from the position before the move, the importer's floor, and
 * it is kept whatever that is, so a band where it pays nothing still measures.
 * `walked` holds its lines as far as the answers go, once its mistakes are
 * judged, so a screen can show them filling in: none where it has no mistake.
 */
export function measureSetup(input: SetupInput): {
  readonly setup?: Setup;
  readonly walked?: WalkedLines;
  /** Every answer the measure needs is in, and its sketch budget held none back. */
  readonly whole: boolean;
  readonly requests: readonly Request[];
} {
  const entering = input.line.at(-1);
  if (entering === undefined) throw new Error('A set-up is entered by a move');
  const searches = searchesFor({
    ...input,
    limits: { ...input.limits, minPayoff: -Infinity },
  });
  const { context } = searches;
  const from = openingAt(input.start, input.line.slice(0, -1));
  const board = scoreIn(fullAnalysis(from, context), context);
  const measure = measuring(context, confirmedMistakes(context), board);
  const playable = !resultAt(from) && from.pos.turn === input.side;
  const measured = !playable
    ? {}
    : measure({
        to: legalChild(from, entering, 1),
        games: undefined,
        wayIn: () => ({ from, line: [entering], reach: 1, reachOnce: false }),
      });
  const { requests, cut } = searches.asked();
  return { ...measured, whole: !requests.length && !cut, requests };
}

const searchesFor = ({ side, answers, limits }: SetupInput) =>
  new SetupSearches({ side, answers, limits: { ...LIMITS, ...limits } });

/** The punishing side's best-play score by `analysis`, once there is one. */
const scoreIn = (analysis: Analysis | undefined, { side }: SetupContext) =>
  analysis && bestScore(analysis, side);

/**
 * Measures one entered position after another, for one run, in this order:
 * its mistakes, the full searches before and after the entering move (whose
 * scores say what the move gave away), then its lines. `setup` is undefined
 * where no likely reply is a mistake, where its payoff doesn't clear
 * `minPayoff`, and while answers are missing; `walked` is there once its
 * mistakes are judged, measured or not.
 */
function measuring(context: SetupContext, mistakesAt: MistakesAt, board: number | undefined) {
  const linesAt = linesFrom(context, mistakesAt);
  return ({
    to,
    games,
    wayIn,
  }: Entry<Omit<WayIn, 'cost'>>): {
    readonly setup?: Setup;
    readonly walked?: WalkedLines;
  } => {
    const mistakes = mistakesAt(to, games);
    if (!mistakes?.length) return {};
    const way = wayIn();
    const before = scoreIn(fullAnalysis(way.from, context), context);
    const atSetup = fullAnalysis(to, context);
    const setup = scoreIn(atSetup, context);
    const { lines, ends, wonOnce } = linesAt(to, games);
    const defence = atSetup?.lines[0]?.uci;
    const walked = { lines, ...(defence && { defence }) };
    if (before === undefined || setup === undefined || !ends || board === undefined)
      return { walked };
    const scores = { setup, before, board };
    const measured = setupOf(way, mistakes, context, {
      before,
      entering: Math.max(0, before - setup),
      payoff: setupPayoff(ends, scores),
      trapped: setupTrapped(ends, scores),
      trappedOnce: wonOnce,
      ends,
      lines,
    });
    return { setup: measured, walked };
  };
}

/**
 * A set-up's numbers from its likely mistakes alone (`estimateSetups`): the
 * score before the entering move, less what it gave away, plus each
 * mistake's cost at its share, over the higher of the board's score and the
 * score before. Only the mistakes count as trapped lines.
 */
function estimatedSetup(
  entry: Entry,
  mistakes: readonly SetupMistake[] | undefined,
  board: number | undefined,
  context: SetupContext,
) {
  if (!mistakes?.length) return undefined;
  const way = entry.wayIn();
  const before = scoreIn(context.sketch(way.from), context);
  if (before === undefined || board === undefined) return undefined;
  const gained = mistakes.reduce((total, { share, cost }) => total + share * cost, 0);
  return setupOf(way, mistakes, context, {
    before,
    entering: way.cost,
    payoff: before - way.cost + gained - setupBaseline({ board, before }),
    trapped: mistakes.reduce((total, { share }) => total + share, 0),
    trappedOnce: mistakes.length === 1 && playedOnce(mistakes[0]) ? true : undefined,
  });
}

/** The set-up entered this way, from its measured numbers, if its payoff clears `minPayoff`. */
function setupOf(
  { line, reach, reachOnce }: Omit<WayIn, 'from' | 'cost'>,
  mistakes: readonly SetupMistake[],
  { limits }: SetupContext,
  {
    payoff,
    trapped,
    trappedOnce,
    ...rest
  }: Pick<Setup, 'before' | 'entering' | 'payoff' | 'trapped' | 'trappedOnce' | 'ends' | 'lines'>,
): Setup | undefined {
  const worth = setupWorth({ payoff, trapped }, limits.minPayoff);
  return (
    worth && {
      line,
      mistakes,
      reach,
      ...(reachOnce && { reachOnce }),
      ...worth,
      ...(trappedOnce && { trappedOnce }),
      score: reach * payoff,
      ...rest,
    }
  );
}
