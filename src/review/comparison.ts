/**
 * A move of the game beside Stockfish's top moves from the same position,
 * each with how it changes the position for the learner, as the review's
 * move card lists them. Pure, like the rest of the review.
 */
import { type EngineVerdict, engineVerdict, type MoveQuality } from '@/analysis/quality';
import {
  type Analysis,
  type FinalAnalysis,
  finalOnly,
  type MoveChange,
} from '@/evaluation/evaluation';
import { type Color, lineSans, parsePosition, type Ply } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

/** One move of the comparison. */
export interface ComparedMove {
  readonly uci: Uci;
  readonly san: string;
  /** How it changes the position for the learner beside Stockfish's best; none until that's known. */
  readonly change?: MoveChange;
  /**
   * Stockfish's label for one of its top moves (`engineVerdict`), as the
   * lesson's list labels its rows: `best` for the first. The move played
   * has none here: its label is the review's (`ReviewMove`).
   */
  readonly quality?: MoveQuality;
}

export interface Comparison {
  /** The move played. */
  readonly played: ComparedMove;
  /** Stockfish's top moves from the same position, best first, without the move played. */
  readonly others: readonly ComparedMove[];
}

/**
 * The move that leads to `plies[ply]` (from 1) beside Stockfish's top moves
 * from `plies[ply - 1]`, once its search there is final. Every move is
 * judged by the one rule (`engineVerdict`), so a top move's label is the one
 * the move gets when played in place of the game's: it reads as the pawns it
 * gains or loses for `learner` beside Stockfish's best, so the best reads
 * "0.0". Example: for Black after 7.Nc3, 7...Qxb2 reads "−3.3" and Mistake
 * beside 7...Nc6's "0.0" and Best. A book move, never searched, has no
 * changes and no other moves, and neither has any move until the search
 * before it is final.
 */
export function compareMove(
  plies: readonly Ply[],
  analyses: readonly (Analysis | undefined)[],
  ply: number,
  learner: Color,
): Comparison {
  const { fen, turn } = plies[ply - 1];
  const { uci, san } = plies[ply].move!;
  const before = finalOnly(analyses[ply - 1]);
  /** Stockfish's verdict on `move`, with `after` the final analysis of where it leads; one it lists needs none. */
  const verdict = (move: Uci, after?: FinalAnalysis): EngineVerdict | undefined =>
    before && engineVerdict(before, after, move, turn, learner);
  const pos = parsePosition(fen)!;
  const others = (before?.lines ?? []).flatMap(({ uci: other }) => {
    if (!other || other === uci) return [];
    const judged = verdict(other);
    return [
      {
        uci: other,
        san: lineSans([other], pos)[0],
        change: judged?.change,
        quality: judged?.quality,
      },
    ];
  });
  return { played: { uci, san, change: verdict(uci, finalOnly(analyses[ply]))?.change }, others };
}
