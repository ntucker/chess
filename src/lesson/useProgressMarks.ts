/** The learner's saved progress in a lesson: read, earned, and shown as the list's marks. */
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
 * The learner's progress in `lesson`, read from what is saved, and earned as
 * the board shows each position (`view`, after `line`). `walk` is the opened
 * guide's, whose marks are those of every lesson of its side with
 * `walkAnywhere` (`useLesson`).
 */
export function useProgressMarks({
  lesson,
  walk,
  walking,
  walkAnywhere,
  view,
  line,
  picking,
  mode,
  places,
}: {
  readonly lesson: Lesson;
  readonly walk: Lesson | undefined;
  /** The game plays `walk`, which is `lesson` then. */
  readonly walking: boolean;
  readonly walkAnywhere: boolean;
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
  const progress = everyProgress[lesson.id] ?? UNTOUCHED;
  const walkProgress = useMemo(
    () => (walkAnywhere ? marksOf(everyProgress, sideLessons(index, lesson.side)) : progress),
    [walkAnywhere, everyProgress, index, lesson.side, progress],
  );
  const played = walking ? walkProgress : progress;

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
      // addMark keeps a mark already there; checking first skips the request.
      if (!earned || hasMark(everyProgress[id] ?? UNTOUCHED, earned, key)) continue;
      // Saving can't fail beyond storage being blocked, which addMark already allows for.
      ctrl.fetch(addMark, { lesson: id, mark: earned, key }).catch(() => {});
    }
  }, [ctrl, picking, places, view.place, walk, lesson.id, key, mode, everyProgress]);

  // Where the openings are picked, each row is marked from its lessons'
  // progress and the line ends the index lists, so no lesson loads for it.
  const marks = useMemo(() => {
    // In a guide's walk its marks from its side's lessons stand for the lesson's (`walkAnywhere`).
    const marked = { ...everyProgress, [lesson.id]: played };
    return listMarks({ lesson, index, line, progress: marked, view, picking });
  }, [picking, index, everyProgress, played, lesson, view, line]);

  return {
    /** The lesson's saved progress marks. */
    progress,
    /** The marks of the opened guide's walk. */
    walkProgress,
    /** The marks of what the game plays: `walkProgress` in the guide's walk, else `progress`. */
    played,
    /** Each candidate row's progress mark, by its move (`listMarks`). */
    marks,
  };
}
