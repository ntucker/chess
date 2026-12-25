/** What starts a Practice run and keeps it counting the game's moves. */
import { useMemo } from 'react';

import type { BookLabels } from '@/analysis/quality';
import type { Color, Ply } from '@/game/replay';

import type { LessonMode } from './guidance';
import type { Uci } from './lesson';
import { beforeSideMoves, moveKinds } from './practice';
import type { ScreenStore } from './screen';

/**
 * Keeps the Practice run in `screen` counting the game's `moves` as the
 * screen gets them, whoever played them and however many landed at once.
 * Returns how the learner starts one: by choosing Practice, or in it by
 * playing on the board before any move of their own (`modeReducer`). The
 * first `picks` moves only pick the opening (`useOpeningPick`), so they
 * don't count as their own.
 */
export function usePracticeRun(
  [{ mode: run }, dispatch]: ScreenStore,
  {
    side,
    walkId,
    moves,
    plies,
    ply,
    book,
    picks,
  }: {
    /** The learner's. */
    readonly side: Color;
    /** The lines of the opened guide the run follows (`Lesson.walk`'s id), if any. */
    readonly walkId: string | undefined;
    readonly moves: readonly Uci[];
    readonly plies: readonly Ply[];
    /** The board's position in `plies`. */
    readonly ply: number;
    readonly book: BookLabels;
    readonly picks: number;
  },
) {
  // By hand, though it's cheap: without a hook call the React Compiler skips this
  // function, and `chooseMode` would change at every depth of a search.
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
