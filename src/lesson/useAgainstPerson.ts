/** The guide's view against the person chosen as the opponent, beside players at their level. */
import { useMemo } from 'react';

import { useLevelShares } from '@/lichess/useLevelShares';
import { isMaia } from '@/opponent/opponent';
import { useKnownOpponent } from '@/opponent/useOpponent';
import type { PlayedPerson } from '@/profile/person';
import { pastGuesses } from '@/profile/training';
import { useGuesses } from '@/resources/guesses';
import { useEstimate } from '@/resources/habits';
import { useTrained } from '@/resources/training';

import type { Uci } from './lesson';
import { againstPerson, type LessonView, type LessonViewInput } from './view';

const NO_SHARES = {};

/**
 * `view`, the guide's where `line` leads, against `profile` (`againstPerson`),
 * with how often players at their level play each move once that is asked for
 * (`useLevelShares`), or where they have no game, with what they are likely to
 * play, once that is guessed (`useGuesses`). Past where moves are guessed, the
 * Maia that plays on, if one does, lists its own. Each is asked for only while
 * the screen lists the replies (`listed`). `view` itself where nobody is
 * played against.
 */
export function useAgainstPerson<View extends LessonView | undefined>(
  view: View,
  line: readonly Uci[],
  {
    opponent,
    profile,
    listed,
  }: Pick<LessonViewInput, 'opponent'> & {
    readonly profile: PlayedPerson | undefined;
    readonly listed: boolean;
  },
): View | LessonView {
  const counted = useMemo(
    () => (view && profile ? againstPerson(view, opponent, profile) : view),
    [view, opponent, profile],
  );
  // Asked for even where the guide counts every move of its own: Stockfish's best and the
  // opportunities' moves join the list later, and compare too.
  const known = useKnownOpponent();
  const level = useLevelShares(line, opponent, known !== undefined && listed && !!counted?.theirs);
  const beyondGames = listed && !!counted && !counted.learnerToMove && !counted.theirs;
  const guessed = useGuesses(profile?.whole, line, beyondGames);
  const trained = useTrained(profile);
  const asksMaia =
    !!profile &&
    beyondGames &&
    pastGuesses(line.length, trained) &&
    !counted.candidates.length &&
    known !== undefined &&
    isMaia(known);
  const rating = asksMaia ? known : undefined;
  const { data, error } = useEstimate(rating, line);
  // Until Maia has answered, no shares: the list waits for them, rather than ask lichess for others.
  const shares = data?.shares ?? NO_SHARES;
  const estimated = useMemo(
    () => (rating === undefined || error ? undefined : { rating, shares }),
    [rating, error, shares],
  );
  return useMemo(
    () =>
      view && profile && (level || guessed || estimated)
        ? againstPerson(view, opponent, profile, { level, guessed, estimated })
        : counted,
    [view, opponent, profile, level, guessed, estimated, counted],
  );
}
