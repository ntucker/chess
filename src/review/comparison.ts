/**
 * A move of the game beside Stockfish's top moves from the same position,
 * each with how it changes the position for the learner, as the review's
 * move card lists them. Pure, like the rest of the review.
 */
import { type BookLabel, engineVerdict } from '@/analysis/quality';
import type { FinalAnalysis, MoveChange } from '@/evaluation/evaluation';
import { type Color, lineSans, parsePosition } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import { labelInstead, type ReviewInput, type ReviewMove } from './review';

/** One move of the comparison. */
export interface ComparedMove {
  readonly uci: Uci;
  readonly san: string;
  /** How it changes the position for the learner beside Stockfish's best; none until that's known. */
  readonly change?: MoveChange;
}

/** One of Stockfish's top moves, labelled as it would be played in place of the game's (`labelInstead`). */
export interface RankedMove extends ComparedMove {
  readonly label: ReviewMove;
}

export interface Comparison {
  /** The move played. */
  readonly played: ComparedMove;
  /** Stockfish's top moves from the same position, best first, without the move played. */
  readonly others: readonly RankedMove[];
}

/**
 * The move that leads to `game.plies[ply]` (from 1) beside Stockfish's top
 * moves from `plies[ply - 1]`, once its search there is final. Each reads as
 * the pawns it gains or loses for `learner` beside Stockfish's best
 * (`engineVerdict`), so the best reads "0.0", and each of Stockfish's moves
 * has the label it gets played in place of the game's (`labelInstead`), a
 * book move's from `book`, the guide's book moves there (`bookMovesAt`).
 * Example: for Black after 7.Nc3, 7...Qxb2 reads
 * "−3.3" and Blunder beside 7...Nc6's "0.0" and Best. A book move, never
 * searched, has no changes and no other moves, and neither has any move until
 * the search before it is final.
 */
export function compareMove(
  game: ReviewInput,
  ply: number,
  learner: Color,
  book: ReadonlyMap<Uci, BookLabel>,
): Comparison {
  const { plies, analyses } = game;
  const { fen, turn } = plies[ply - 1];
  const { uci, san } = plies[ply].move!;
  const before = game.book[ply - 1] ? undefined : analyses[ply - 1];
  /** How `move` changes the position, by `after`, the final analysis of where it leads: a move `before` lists needs none. */
  const changeOf = (move: Uci, after?: FinalAnalysis) =>
    before && engineVerdict(before, after, move, turn, learner)?.change;
  const pos = parsePosition(fen)!;
  const others = (before?.lines ?? []).flatMap(({ uci: other }) =>
    other && other !== uci
      ? [
          {
            uci: other,
            san: lineSans([other], pos)[0],
            change: changeOf(other),
            label: labelInstead(game, ply - 1, { uci: other, book: book.get(other) }),
          },
        ]
      : [],
  );
  return { played: { uci, san, change: changeOf(uci, analyses[ply]) }, others };
}
