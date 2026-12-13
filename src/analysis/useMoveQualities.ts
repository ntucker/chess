import { useMemo } from 'react';

import type { EvaluationEngine } from '@/evaluation/evaluation';
import type { Ply } from '@/game/replay';
import { useFinalAnalyses, useSearch } from '@/resources/analysis';

import { type BookLabels, labelMove, type MoveQuality, refutation } from './quality';

/** Each move's label, and the reply that punishes it, if one clearly does. */
export interface MoveJudgements {
  /** `qualities[n]` labels the move that leads to `plies[n + 1]`. */
  readonly qualities: readonly (MoveQuality | undefined)[];
  /** `refutations[n]` punishes that move (`refutation`), from the same analyses. */
  readonly refutations: readonly (string | undefined)[];
}

const NO_BOOK: BookLabels = [];

/**
 * Each move's label, from `engine`'s final analyses of the positions before
 * and after it (`labelMove`, the rule the review shares): `qualities[n]`
 * labels the move that leads to `plies[n + 1]`, once those are final. Only
 * final analyses count, so a move gets the same label whichever screen
 * shows it, in whatever order: the bar and lines show a search as it
 * deepens, but a label waits for it to finish. The reply that punishes a
 * mistake or blunder comes from the same analysis of the position after it,
 * so it shows with the label.
 *
 * A move `book` labels (`book[n]` for the nth move) takes that label at once
 * (`BookLabel`: the guide's book move, or an opportunity's); the engine never
 * judges it.
 *
 * Only the move leading to `plies[shown]` (the board's) asks for its
 * analyses: a search takes seconds on a phone, and the engine runs the
 * newest request first. The other labels fill in as the board shows each
 * move. Behind another screen it asks for nothing (`useSearch`).
 *
 * ```ts
 * const { qualities } = useMoveQualities(plies, ply, 'stockfish', bookMoves(lesson, moves));
 * ```
 */
export function useMoveQualities(
  plies: readonly Ply[],
  shown: number,
  engine: EvaluationEngine,
  book: BookLabels = NO_BOOK,
): MoveJudgements {
  const moves = useMemo(() => plies.slice(1).map(({ move }) => move!.uci), [plies]);
  // The moves before each position: `lines[n]` leads to `plies[n]`.
  const lines = useMemo(() => plies.map((_, n) => moves.slice(0, n)), [plies, moves]);
  // The board's ply, when its move is one to judge.
  const judgedPly = shown > 0 && !book[shown - 1] ? shown : undefined;
  /** The line to the position `offset` plies from the board's, if its move is judged. */
  const judgedLine = (offset: number) =>
    judgedPly === undefined ? null : lines[judgedPly + offset];
  // The position before first: the engine searches the newest asked for, the board's.
  useSearch(engine, judgedLine(-1));
  useSearch(engine, judgedLine(0));
  const analyses = useFinalAnalyses(engine, lines);
  // The same arrays through every depth of a search, so a screen given them
  // redraws only when a label arrives.
  return useMemo(() => {
    // No legal-move counts here, so a forced move waits for its own search,
    // which labels it best; the review counts them and labels it at once.
    const qualities = moves.map(
      (uci, n) =>
        labelMove({
          uci,
          mover: plies[n].turn,
          book: book[n],
          before: analyses[n],
          after: analyses[n + 1],
        })?.quality,
    );
    const refutations = qualities.map((quality, n) =>
      refutation(quality, analyses[n + 1], plies[n].turn),
    );
    return { qualities, refutations };
  }, [moves, plies, book, analyses]);
}
