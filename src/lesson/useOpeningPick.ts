/** Where on the board the learner is still picking the opening. */
import { use, useMemo } from 'react';

import { LessonIndexContext } from '@/resources/lesson';

import type { Lesson, Uci } from './lesson';
import { guidePath, pickingMoves } from './openings';
import type { OpportunityGuide } from './opportunityGuide';
import type { LessonView } from './view';

/**
 * Whether the board, at `view`, is where the learner picks the
 * opening (`picking`): nobody replies there, so the learner plays both sides.
 * And how many of the game's `moves` pick it (`picks`), which are no move of
 * the learner's own.
 *
 * Openings may share moves past the set-up of an `opened` guide. There a
 * Practice run plays the guide's `walk`, so the learner picks nothing: the
 * opponent replies, and the learner's answers are a quiz. Explore still picks
 * there, but `picks` ends at the set-up in both, so an answer Explore showed
 * is a move of the learner's and Practice doesn't start clean after it.
 */
export function useOpeningPick({
  lesson,
  walk,
  walking,
  opened,
  view,
  moves,
}: {
  readonly lesson: Lesson;
  readonly walk: Lesson | undefined;
  /** The game plays `walk`, not the lesson. */
  readonly walking: boolean;
  readonly opened: OpportunityGuide | undefined;
  readonly view: LessonView;
  readonly moves: readonly Uci[];
}) {
  const index = use(LessonIndexContext);
  const setupPly = walk && opened ? view.keys.indexOf(opened.key) : -1;
  const inSetup = walking && setupPly >= 0 && view.ply >= setupPly;
  const path = guidePath(index, lesson.side, moves);
  const picking = !inSetup && path.steps[view.ply].picking;
  const picks = useMemo(() => {
    const shared = pickingMoves(path);
    return setupPly >= 0 ? Math.min(shared, setupPly) : shared;
  }, [path, setupPly]);
  return { picking, picks };
}
