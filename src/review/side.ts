/**
 * The learner's side line (`SideLine`, screen.ts) as the review shows it:
 * each of its moves judged as the game's are (`labelMove`), beside
 * Stockfish's top moves from the same position. Example: off 3.Bb5, the
 * side line 3.Bc4 Bc5 reads as two moves, each with its label once
 * Stockfish has searched the positions around it. Pure, like the rest of the review.
 */
import { type BookLabel, labelMove, type MoveQuality } from '@/analysis/quality';
import { type Analysis, finalOnly } from '@/evaluation/evaluation';
import { type Color, legalMoveCountAt, type Ply } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import { type Comparison, compareMove } from './comparison';

/** A move of the side line, as its card and the line's strip show it. */
export interface SideMove {
  readonly san: string;
  readonly mover: Color;
  /** Its label: a book move's at once, any other's once both positions around it are searched. */
  readonly quality?: MoveQuality;
  readonly comparison: Comparison;
  /** Whether a search its label needs gave up, so it gets none. */
  readonly failed: boolean;
}

/** What `sideMoves` reads. */
export interface SideOf {
  /** The positions along the game's moves to the side line, then the side line's. */
  readonly plies: readonly Ply[];
  /** The analysis of each of `plies`, where the store has one. */
  readonly analyses: readonly (Analysis | undefined)[];
  /** The game's ply the side line leaves from: `plies[from + 1]` follows its first move. */
  readonly from: number;
  readonly learner: Color;
  /** The guide's book moves in the position before each side move, with their labels. */
  readonly book: (before: number) => ReadonlyMap<Uci, BookLabel>;
  /** Whether the search of `plies[position]` gave up. */
  readonly failed: (position: number) => boolean;
}

/** Each move of the side line, from its first, judged as far as the analyses allow. */
export function sideMoves({ plies, analyses, from, learner, book, failed }: SideOf): SideMove[] {
  return plies.slice(from + 1).map((ply, n) => {
    const at = from + n + 1;
    const { uci, san } = ply.move!;
    const before = plies[at - 1];
    const label = labelMove({
      uci,
      mover: before.turn,
      book: book(at - 1).get(uci),
      legal: legalMoveCountAt(before.fen),
      before: finalOnly(analyses[at - 1]),
      after: finalOnly(analyses[at]),
    });
    return {
      san,
      mover: before.turn,
      quality: label?.quality,
      // A book move is the guide's: no other moves beside it, as in the game.
      comparison: compareMove(plies, label?.status === 'book' ? [] : analyses, at, learner),
      failed: !label && (failed(at - 1) || failed(at)),
    };
  });
}

/**
 * The position along the side line Stockfish should search next for the
 * move the board shows (`plies[at]`, after it): that position, then the one
 * before, while either isn't final and its search hasn't given up.
 */
export function sideSearch(
  analyses: readonly (Analysis | undefined)[],
  failed: (position: number) => boolean,
  at: number,
) {
  return [at, at - 1].find((n) => !finalOnly(analyses[n]) && !failed(n));
}
