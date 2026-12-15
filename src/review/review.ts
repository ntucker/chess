/**
 * A finished (or abandoned) game, judged move by move for the review page:
 * each move's label, the moments worth stopping at, and each side's tally.
 * Pure: everything here is worked out from the moves, which of them the
 * lesson's guide recommends, and the final analyses already in the store, so
 * it fills in by itself as searches finish.
 */
import {
  type BookLabel,
  type BookLabels,
  judgement,
  labelMove,
  type MoveQuality,
  type ReviewQuality,
} from '@/analysis/quality';
import {
  type Analysis,
  type FinalAnalysis,
  isFinal,
  scoreFor,
  sketchOnly,
} from '@/evaluation/evaluation';
import { type Color, parsePosition, type Ply, replay } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import { movesGivenUp, refine } from './refine';

/**
 * One move of the game as the review judges it: the move leading from
 * `plies[ply]` to `plies[ply + 1]`, and how far the review has got with it.
 */
export type ReviewMove = { readonly ply: number; readonly mover: Color } & (
  | {
      /** A book move: labelled by its `BookLabel`, never searched. */
      readonly status: 'book';
      readonly quality: BookLabel;
    }
  | {
      /** The only legal move: labelled `best`, as the game labels it, and left out of accuracy. */
      readonly status: 'forced';
      readonly quality: 'best';
    }
  | {
      /** A position its label needs failed to search, or can't be reached: no label, and left out of accuracy. */
      readonly status: 'failed';
      readonly quality?: undefined;
    }
  | {
      /** The analyses its label needs aren't final yet. */
      readonly status: 'waiting';
      readonly quality?: undefined;
      /**
       * Meanwhile, the label the analyses so far give it (`ReviewInput.reached`,
       * from sketches on, by `judgement`), which final ones confirm or
       * replace (`shownQuality`). Never Brilliant, Great or Miss, which
       * `refine` makes only from final analyses.
       */
      readonly sketch?: MoveQuality;
    }
  | {
      readonly status: 'judged';
      /** `judgeMove`'s label, or the one `refine` makes of it. */
      readonly quality: ReviewQuality;
      /** The mover's expected score (0 to 1) before the move and after it, as the label measured them. */
      readonly before: number;
      readonly after: number;
    }
);

/** What the review needs to know about a game. */
export interface ReviewInput {
  /** Every position of the game; `plies[n]` follows the nth move. */
  readonly plies: readonly Ply[];
  /** Each book move's label (`bookMoves`); empty for a game with no lesson. */
  readonly book: BookLabels;
  /** How many moves are legal in each position, `legal[n]` in `plies[n]` (`legalMoveCountAt`). */
  readonly legal: readonly number[];
  /** Stockfish's final analysis of each position, where the store has one. */
  readonly analyses: readonly (FinalAnalysis | undefined)[];
  /** Positions whose search the engine gave up on. */
  readonly failed: ReadonlySet<number>;
  /** What each move gives up in material, `givenUp[n]` by the move from `plies[n]` (`movesGivenUp`). */
  readonly givenUp: readonly number[];
  /**
   * Whatever Stockfish's analysis of each position has reached, a sketch or
   * final, where the store has one: what a move still waiting reads meanwhile
   * (`sketch`). Without it, a waiting move has none.
   */
  readonly reached?: readonly (Analysis | undefined)[];
}

/**
 * Each move of the game, labelled as far as the final analyses allow
 * (`labelMove`, as the game labels it, then `refine`), or why it isn't yet.
 */
export function reviewMoves(input: ReviewInput): ReviewMove[] {
  const labelled = input.plies.slice(0, -1).map((_, ply) => labelledMove(input, ply));
  return labelled.map((move) => withSketch(refined(move, labelled[move.ply - 1], input), input));
}

/** `move`, while it waits, with the label the analyses so far give it (`sketch`). */
function withSketch(move: ReviewMove, { plies, reached }: ReviewInput): ReviewMove {
  if (move.status !== 'waiting') return move;
  const { ply, mover } = move;
  // Shallower searches swing too much to name a move.
  const before = sketchOnly(reached?.[ply]);
  if (!before) return move;
  const after = sketchOnly(reached?.[ply + 1]);
  const sketch = judgement(before, after, plies[ply + 1].move!.uci, mover);
  return sketch ? { ...move, sketch: sketch.quality } : move;
}

/** The label `move` shows: its own, or while it waits, the one the analyses so far give it (`sketch`). */
export const shownQuality = (move: ReviewMove) =>
  move.status === 'waiting' ? move.sketch : move.quality;

/** A move played in place of the game's: what `labelInstead` needs of it. */
export interface PlayedInstead {
  readonly uci: Uci;
  /** Its `BookLabel` where the lesson's guide books it there. */
  readonly book?: BookLabel;
  /** The final analysis of the position it reaches, where the store has one: a move the analysis before it lists needs none. */
  readonly after?: FinalAnalysis;
}

/**
 * `move` played in place of the game's move from `plies[ply]`, labelled as
 * `reviewMoves` labels the move of a line that plays it there, so the move
 * reads the same wherever it shows: as one of Stockfish's moves, a retry's
 * try or answer, or a side line's move. Example: Stockfish's top move, where
 * its second loses a lot, reads Great, not Best, before it is played.
 */
export function labelInstead(game: ReviewInput, ply: number, move: PlayedInstead): ReviewMove {
  const before = game.plies[ply];
  const reached = replay([move.uci], parsePosition(before.fen)!)[1];
  // Never searched, so never labelled: a move from a stale screen or lesson.
  if (!reached) return { ply, mover: before.turn, status: 'failed' };
  // Every field named, each cut to the line, so none carries the game's positions past `ply`.
  const line: ReviewInput = {
    plies: [...game.plies.slice(0, ply + 1), reached],
    legal: game.legal.slice(0, ply + 1),
    book: truncatedWith(game.book, ply, move.book),
    analyses: truncatedWith(game.analyses, ply + 1, move.after),
    givenUp: truncatedWith(game.givenUp, ply, movesGivenUp([before, reached])[0]),
    // The game's own searches past `ply` are of other positions.
    failed: new Set([...game.failed].filter((failed) => failed <= ply)),
  };
  return refined(labelledMove(line, ply), ply > 0 ? labelledMove(game, ply - 1) : undefined, line);
}

/** `list`'s entries before `at`, which it may not hold, then `value`. */
const truncatedWith = <T>(list: readonly T[], at: number, value: T): T[] => [
  ...Array.from({ length: at }, (_, n) => list[n]),
  value,
];

/** `move` with the label `refine` makes of a judged one, `previous` being the move before it. */
const refined = (move: ReviewMove, previous: ReviewMove | undefined, game: ReviewInput) =>
  move.status === 'judged' ? { ...move, quality: refine(move, previous, game) } : move;

/** The move from `plies[ply]` with `labelMove`'s label, as the game labels it, or why it hasn't one yet. */
function labelledMove(
  { plies, book, legal, analyses, failed }: ReviewInput,
  ply: number,
): ReviewMove {
  const mover = plies[ply].turn;
  const before = analyses[ply];
  const label = labelMove({
    uci: plies[ply + 1].move!.uci,
    mover,
    book: book[ply],
    legal: legal[ply],
    before,
    after: analyses[ply + 1],
  });
  if (!label) {
    // With the position before final, the label waits only on the one after.
    const lost = before
      ? lostPosition(failed, analyses, ply + 1)
      : lostPosition(failed, analyses, ply);
    return { ply, mover, status: lost ? 'failed' : 'waiting' };
  }
  if (label.status !== 'judged') return { ply, mover, ...label };
  return {
    ply,
    mover,
    status: 'judged',
    quality: label.quality,
    before: scoreFor(before!.lines[0].evaluation, mover),
    after: scoreFor(label.evaluation, mover),
  };
}

/**
 * Whether the search of position `ply` (`plies[ply]`) failed for good: the
 * engine gave up on it (`failed`) and the store has no final analysis of it.
 */
export const lostPosition = (
  failed: ReadonlySet<number>,
  analyses: readonly (Analysis | undefined)[],
  ply: number,
) => failed.has(ply) && !isFinal(analyses[ply]);

/**
 * The positions the label of the move from position `ply` needs, in order:
 * the one before it, the one after it, and the one before the opponent's
 * previous move, which the Miss label reads.
 */
export const labelPositions = (ply: number) => (ply > 0 ? [ply, ply + 1, ply - 1] : [ply, ply + 1]);

/**
 * Whether the review searches the position after `ply` of a game of
 * `moves` moves in full: a move the guide doesn't recommend leads into it
 * or out of it. A position only book moves touch is never searched, since
 * its moves are labelled `book`.
 */
export const judgedPosition = (book: BookLabels, ply: number, moves: number) =>
  (ply > 0 && !book[ply - 1]) || (ply < moves && !book[ply]);

/** The labels whose moves are worth stopping at: the review's own three, and the worst two. */
const MOMENTS: ReadonlySet<ReviewQuality | undefined> = new Set([
  'brilliant',
  'great',
  'miss',
  'mistake',
  'blunder',
]);

/**
 * The learner's moves worth stopping at, in game order (their plies): their
 * brilliant, great and missed moves, mistakes and blunders, and
 * `leftGuidePly`, the move where they left the lesson's guide (`learnerLeft`),
 * if any.
 */
export function moments(
  moves: readonly ReviewMove[],
  learner: Color,
  leftGuidePly?: number,
): number[] {
  return moves
    .filter(
      ({ ply, mover, quality }) =>
        mover === learner && (ply === leftGuidePly || MOMENTS.has(quality)),
    )
    .map(({ ply }) => ply);
}

/**
 * The moment "Next moment" goes to: the earliest of `moments` not yet
 * `visited`, so one confirmed late, behind the board, isn't skipped.
 */
export const nextMoment = (moments: readonly number[], visited: ReadonlySet<number>) =>
  moments.find((ply) => !visited.has(ply));

/** The labels of moves that gave nothing much away: best and good, and the review's Brilliant and Great. */
const FINE: ReadonlySet<ReviewQuality | undefined> = new Set([
  'best',
  'good',
  'brilliant',
  'great',
]);

/** The expected score (0 to 1) a judged move gave away for its mover; none for a move not judged. */
export const lostBy = (move: ReviewMove) =>
  move.status === 'judged' ? move.before - move.after : undefined;

/** Whether a move labelled `quality` gave nothing much away (`FINE`). */
export const isFine = (quality: ReviewQuality | undefined) => FINE.has(quality);

/** Every label, from the best moves to the worst: the order the tally lists them in. */
export const LABELS_BEST_FIRST = [
  'brilliant',
  'great',
  'best',
  'good',
  'book',
  'opportunity',
  'inaccuracy',
  'miss',
  'mistake',
  'blunder',
] as const satisfies readonly ReviewQuality[];

/** The labels the tally lists only where a move got them: most lessons have no opportunity. */
export const LISTED_WHEN_COUNTED: ReadonlySet<ReviewQuality> = new Set(['opportunity']);

/** How many moves got each label. */
export type Tally = Readonly<Partial<Record<ReviewQuality, number>>>;

/** How many of `side`'s judged moves got each label. */
export function tally(moves: readonly ReviewMove[], side: Color): Tally {
  const counts: Partial<Record<ReviewQuality, number>> = {};
  for (const { mover, quality } of moves) {
    if (mover === side && quality) counts[quality] = (counts[quality] ?? 0) + 1;
  }
  return counts;
}
