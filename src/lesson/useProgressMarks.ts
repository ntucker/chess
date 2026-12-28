/** The learner's saved progress in a lesson: read, earned, and shown as the list's marks. */
import { useController, useSuspense } from '@data-client/react';
import { use, useEffect, useMemo } from 'react';

import { hasMark, type Mark, marksOf, type SavedProgress, UNTOUCHED } from '@/progress/progress';
import { LessonIndexContext } from '@/resources/lesson';
import { addMark, getProgress } from '@/resources/progress';

import { linePlace } from './cleanRun';
import type { Lesson, PositionKey, Uci } from './lesson';
import { earnedMark, listMarks } from './marks';
import { sideLessons } from './openings';
import type { ModeState } from './practice';
import type { LessonView } from './view';

/** Marks `key` as `earned` in the lesson `id`, unless `progress` has it. */
function useEarned(
  id: string,
  progress: SavedProgress,
  earned: Mark | undefined,
  key: PositionKey,
) {
  const ctrl = useController();
  const marks = progress[id] ?? UNTOUCHED;
  useEffect(() => {
    // addMark keeps a mark already there; checking first skips the request.
    if (earned && !hasMark(marks, earned, key)) {
      // Saving can't fail beyond storage being blocked, which addMark already allows for.
      ctrl.fetch(addMark, { lesson: id, mark: earned, key }).catch(() => {});
    }
  }, [ctrl, earned, key, id, marks]);
}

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
  ended,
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
  /** Another lesson whose line ends at the board's position, as the game goes on in `lesson` (`lineEndedIn`). */
  readonly ended: string | undefined;
}) {
  const index = use(LessonIndexContext);
  const everyProgress = useSuspense(getProgress);
  const progress = everyProgress[lesson.id] ?? UNTOUCHED;
  const walkProgress = useMemo(
    () => (walkAnywhere ? marksOf(everyProgress, sideLessons(index, lesson.side)) : progress),
    [walkAnywhere, everyProgress, index, lesson.side, progress],
  );
  const played = walking ? walkProgress : progress;

  // The board's position earns its mark once it shows. An effect, since a
  // position shows by many events (a move, a step, the opponent's reply, a
  // mode change), and showing it is what earns the mark. Where the openings
  // are picked earns none: its rows are other lessons' (below).
  // In Explore, a guide's position past the lesson's lines is the walk's.
  const { key } = view;
  const place = view.place === 'beyond' && walk ? linePlace(walk, key) : view.place;
  const earned = picking ? undefined : earnedMark(place, mode);
  useEarned(lesson.id, everyProgress, earned, key);
  // The learner may never play this position in the lesson left again without leaving it, so it
  // is marked there too, or none of its rows above could be passed.
  useEarned(ended ?? lesson.id, everyProgress, ended ? earnedMark('end', mode) : undefined, key);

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
