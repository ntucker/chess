/** The learner's saved progress in a side's lessons: read, earned, and shown as the list's marks. */
import { useController, useSuspense } from '@data-client/react';
import { use, useEffect, useMemo } from 'react';

import { hasMark, marksOf, UNTOUCHED } from '@/progress/progress';
import { LessonIndexContext } from '@/resources/lesson';
import { addMark, getProgress } from '@/resources/progress';

import { linePlace } from './cleanRun';
import type { PlaceIn } from './guides';
import type { Lesson, Uci } from './lesson';
import { earnedMark, listMarks } from './marks';
import { sideLessons } from './openings';
import type { ModeState } from './practice';
import type { LessonView } from './view';

/**
 * The learner's progress in the lessons of `lesson`'s side, read from what is
 * saved as one, and earned as the board shows each position (`view`, after
 * `line`) in each lesson it is a position of. `walk` is the opened guide's.
 */
export function useProgressMarks({
  lesson,
  walk,
  view,
  line,
  picking,
  mode,
  places,
}: {
  readonly lesson: Lesson;
  readonly walk: Lesson | undefined;
  readonly view: LessonView;
  readonly line: readonly Uci[];
  readonly picking: boolean;
  readonly mode: ModeState;
  /** Where the board's position stands in each lesson it is a position of (`placesIn`). */
  readonly places: readonly PlaceIn[];
}) {
  const ctrl = useController();
  const index = use(LessonIndexContext);
  const everyProgress = useSuspense(getProgress);
  const progress = useMemo(
    () => marksOf(everyProgress, sideLessons(index, lesson.side)),
    [everyProgress, index, lesson.side],
  );

  // The board's position earns its mark once it shows, in each lesson it is a position of. An
  // effect, since a position shows by many events (a move, a step, the opponent's reply, a
  // mode change), and showing it is what earns the mark. Where the openings
  // are picked earns none: its rows are other lessons' (below).
  // In Explore, a guide's position past the lesson's lines is the walk's.
  const { key } = view;
  useEffect(() => {
    if (picking) return;
    const past = view.place === 'beyond' && walk;
    const all = past ? [...places, { lesson: lesson.id, place: linePlace(walk, key) }] : places;
    for (const { lesson: id, place } of all) {
      const earned = earnedMark(place, mode);
      // Each lesson keeps its own marks, though rows read them together: the review asks which were
      // studied. addMark keeps a mark already there; checking first skips the request.
      if (!earned || hasMark(everyProgress[id] ?? UNTOUCHED, earned, key)) continue;
      // Saving can't fail beyond storage being blocked, which addMark already allows for.
      ctrl.fetch(addMark, { lesson: id, mark: earned, key }).catch(() => {});
    }
  }, [ctrl, picking, places, view.place, walk, lesson.id, key, mode, everyProgress]);

  const marks = useMemo(
    () => listMarks({ lesson, index, line, progress, view, picking }),
    [picking, index, progress, lesson, view, line],
  );

  return {
    /** The saved marks of every lesson of the side together. */
    progress,
    /** Each candidate row's progress mark, by its move (`listMarks`). */
    marks,
  };
}
