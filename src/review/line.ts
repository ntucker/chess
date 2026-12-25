/**
 * A line of moves judged from what Stockfish has found of its positions: the
 * game the review is of, or a side line the learner plays off it, whose
 * positions up to where it left the game are the game's own. Pure, like the
 * rest of the review.
 */
import type { BookLabels } from '@/analysis/quality';
import { type Analysis, finalOnly } from '@/evaluation/evaluation';
import { legalMoveCounts, type Ply, replay } from '@/game/replay';
import { cached } from '@/lesson/cache';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { lineKeys } from '@/lesson/select';

import { movesGivenUp } from './refine';
import { labelPositions, lostPosition, type ReviewInput, reviewMoves } from './review';

/** What Stockfish has found of each position, named by the moves to it from the start. */
export interface Searches {
  /** Its analysis, as far as it has got. */
  readonly analysis: (line: readonly Uci[]) => Analysis | undefined;
  /** Why its search gave up, when it did. */
  readonly error: (line: readonly Uci[]) => Error | undefined;
}

/** A line of moves from the start, with what is worked out from the moves alone. */
export interface Line {
  readonly moves: readonly Uci[];
  /** The positions along it: `plies[n]` follows the nth move. */
  readonly plies: readonly Ply[];
  /** Each position's key (`lineKeys`). */
  readonly keys: readonly PositionKey[];
  /** What each move gives up in material (`movesGivenUp`). */
  readonly givenUp: readonly number[];
  /** How many moves are legal in each position (`legalMoveCounts`). */
  readonly legal: readonly number[];
}

function readLine(moves: readonly Uci[]): Line {
  const plies = replay(moves);
  return {
    moves,
    plies,
    keys: lineKeys(moves),
    givenUp: movesGivenUp(plies),
    legal: legalMoveCounts(plies),
  };
}

/** Each line, by the moves it is of: the game's, or the side line's own. */
const keptLines = new WeakMap<readonly Uci[], Map<string, Line>>();

/**
 * The game's `moves` as a `Line`. Worked out once a game, not each time an analysis lands, since
 * what each move gives up takes a search of every capture.
 */
export const lineOf = (moves: readonly Uci[]) =>
  cached(keptLines, moves, '', () => readLine(moves));

/**
 * The side line `offered` (`offeredLine`) from the start of the game: the game's `moves` to
 * `ply`, then its own. Kept like the game's, until the learner plays another.
 */
export function sideLineOf(moves: readonly Uci[], ply: number, offered: readonly Uci[]) {
  const line = [...moves.slice(0, ply), ...offered];
  return cached(keptLines, offered, line.join(' '), () => readLine(line));
}

/** `line`, its book moves labelled `book`, judged from what `searches` hold (`reviewMoves`). */
export function judgeLine(line: Line, book: BookLabels, searches: Searches) {
  const { moves, plies, givenUp, legal } = line;
  // The moves before each position: `lines[n]` leads to `plies[n]`.
  const lines = plies.map((_, n) => moves.slice(0, n));
  const analyses = lines.map(searches.analysis);
  const final = analyses.map(finalOnly);
  // Why each position's search gave up, where one did.
  const errors = lines.map(searches.error);
  const failed = new Set(errors.flatMap((error, n) => (error ? [n] : [])));
  const input: ReviewInput = {
    plies,
    book,
    legal,
    analyses: final,
    failed,
    givenUp,
    reached: analyses,
  };
  // The positions the label of the move leading to `plies[target]` needs whose search gave up; none at the start.
  const lostFor = (target: number) =>
    target > 0 ? labelPositions(target - 1).filter((n) => lostPosition(failed, analyses, n)) : [];
  return {
    ...line,
    lines,
    book,
    analyses,
    final,
    failed,
    /** What its moves were judged from. */
    input,
    /** Each move as judged so far: `judged[n]` leads to `plies[n + 1]`. */
    judged: reviewMoves(input),
    /** The moves to each position the label of the move leading to `plies[target]` needs whose search gave up. */
    lostLines: (target: number) => lostFor(target).map((n) => lines[n]),
    /** Why the first of those searches gave up, when one did. */
    failure(target: number) {
      const [lost] = lostFor(target);
      return lost === undefined ? undefined : errors[lost];
    },
  };
}

/** A line judged so far (`judgeLine`). */
export type JudgedLine = ReturnType<typeof judgeLine>;
