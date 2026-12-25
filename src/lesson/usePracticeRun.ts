import { useMemo } from 'react';

import type { BookLabels } from '@/analysis/quality';
import type { Ply } from '@/game/replay';

import type { LessonMode } from './guidance';
import type { Lesson, Uci } from './lesson';
import { beforeSideMoves, moveKinds } from './practice';
import type { ScreenStore } from './screen';

/**
 * Keeps the Practice run in `screen` counting the game's `moves` as the
 * screen gets them, whoever played them and however many landed at once.
 * Returns how the learner starts one: by choosing the mode, or by a move
 * played before their first (`modeReducer`), which `picks` moves that pick
 * the opening aren't (`useOpeningPick`).
 */
export function usePracticeRun(
  [{ mode: run }, dispatch]: ScreenStore,
  {
    lesson,
    walk,
    moves,
    plies,
    ply,
    book,
    picks,
  }: {
    readonly lesson: Lesson;
    /** The opened guide's walk, which the run follows. */
    readonly walk: Lesson | undefined;
    readonly moves: readonly Uci[];
    readonly plies: readonly Ply[];
    /** The board's position in `plies`. */
    readonly ply: number;
    readonly book: BookLabels;
    readonly picks: number;
  },
) {
  const walkId = walk?.walk?.id;
  const { side } = lesson;
  // By hand, since the React Compiler takes only a function that calls a hook as one.
  const kinds = useMemo(() => moveKinds(plies, side, book, picks), [plies, side, book, picks]);
  if (run.mode === 'practice') {
    // A guide opened or closed: the run follows another walk, which judges moves its own way.
    if (run.walk !== walkId) {
      dispatch({ type: 'walkChanged', walk: walkId, line: moves, kinds });
    } else if (run.line !== moves) {
      dispatch({ type: 'moved', from: run.line, line: moves, kinds });
    }
  }
  return {
    /** A move played on the board now starts a Practice run: no move of the learner's comes before. */
    startsRun: beforeSideMoves(plies, side, ply, picks),
    /** The learner chooses Explore or Practice. */
    chooseMode: (mode: LessonMode) =>
      dispatch({ type: 'modeChosen', mode, line: moves, kinds, walk: walkId }),
  };
}
