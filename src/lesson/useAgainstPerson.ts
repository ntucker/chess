/** The guide's view against the person chosen as the opponent, beside players at their level. */
import { useMemo } from 'react';

import { useLevelShares } from '@/lichess/useLevelShares';
import type { ProfileGames } from '@/profile/profile';

import type { Uci } from './lesson';
import { againstPerson, type LessonView, type LessonViewInput } from './view';

/**
 * `view`, the guide's where `line` leads, against `profile` (`againstPerson`),
 * with how often players at their level play each move once that is asked for
 * (`useLevelShares`), which it is only while the screen lists the replies
 * (`listed`). `view` itself where nobody is played against.
 */
export function useAgainstPerson<View extends LessonView | undefined>(
  view: View,
  line: readonly Uci[],
  {
    lesson,
    opponent,
    profile,
    listed,
  }: Pick<LessonViewInput, 'opponent'> & {
    readonly lesson: LessonViewInput['lesson'] | undefined;
    readonly profile: ProfileGames | undefined;
    readonly listed: boolean;
  },
): View | LessonView {
  const counted = useMemo(
    () => (view && lesson && profile ? againstPerson(view, { lesson, opponent }, profile) : view),
    [view, lesson, opponent, profile],
  );
  // Asked for even where the guide counts every move of its own: Stockfish's best and the
  // opportunities' moves join the list later, and compare too.
  const level = useLevelShares(line, opponent, listed && !!counted?.theirs);
  return useMemo(
    () =>
      view && lesson && profile && level
        ? againstPerson(view, { lesson, opponent }, profile, level)
        : counted,
    [view, lesson, opponent, profile, level, counted],
  );
}
