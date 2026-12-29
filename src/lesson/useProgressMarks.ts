/** The learner's saved progress in a side's lessons: read, earned, and shown as the list's marks. */
import { useController, useSuspense } from '@data-client/react';
import { use, useEffect, useMemo } from 'react';

import { hasMark, UNTOUCHED } from '@/progress/progress';
import { LessonIndexContext } from '@/resources/lesson';
import { addMark, getProgress } from '@/resources/progress';

import { linePlace } from './cleanRun';
import type { Lesson } from './lesson';
import { earnedMarks, listMarks, sideMarks } from './marks';
import type { ModeState } from './practice';
import type { LessonView } from './view';

/**
 * The learner's progress in the lessons of `lesson`'s side, read from what is
 * saved as one, and earned as the board shows each position (`view`): a seen
 * mark in `lesson`, a passed one in each whose line it ends (`ended`). `walk` is
 * the opened guide's.
 */
export function useProgressMarks({
  lesson,
  walk,
  view,
  picking,
  mode,
  ended,
}: {
  readonly lesson: Lesson;
  readonly walk: Lesson | undefined;
  readonly view: LessonView;
  readonly picking: boolean;
  readonly mode: ModeState;
  /** The lessons, by id, whose line the move that led here played to its end (`endedAt`). */
  readonly ended: readonly string[];
}) {
  const ctrl = useController();
  const index = use(LessonIndexContext);
  const everyProgress = useSuspense(getProgress);
  const progress = useMemo(
    () => sideMarks(everyProgress, index, lesson.side),
    [everyProgress, index, lesson.side],
  );

  // The board's position earns its mark once it shows. An
  // effect, since a position shows by many events (a move, a step, the opponent's reply, a
  // mode change), and showing it is what earns the mark. Where the openings
  // are picked earns none: its rows are other lessons'.
  // In Explore, a guide's position past the lesson's lines is the walk's.
  const { key } = view;
  useEffect(() => {
    if (picking) return;
    const place = view.place === 'beyond' && walk ? linePlace(walk, key) : view.place;
    for (const earned of earnedMarks(lesson.id, place, mode, ended)) {
      // In each lesson's own marks, which say whether it was studied (`touched`), though rows read
      // the side's. addMark keeps a mark already there; checking first skips the request.
      if (hasMark(everyProgress[earned.lesson] ?? UNTOUCHED, earned.mark, key)) continue;
      // Saving can't fail beyond storage being blocked, which addMark already allows for.
      ctrl.fetch(addMark, { ...earned, key }).catch(() => {});
    }
  }, [ctrl, picking, ended, view.place, walk, lesson.id, key, mode, everyProgress]);

  const marks = useMemo(
    () => listMarks({ side: lesson.side, index, progress, view, picking }),
    [picking, index, progress, lesson.side, view],
  );

  return {
    /** The saved marks of every lesson of the side together. */
    progress,
    /** Each candidate row's progress mark, by its move (`listMarks`). */
    marks,
  };
}
