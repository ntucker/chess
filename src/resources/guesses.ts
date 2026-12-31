import { type Controller, useDLE, useQuery } from '@data-client/react';
import { useMemo } from 'react';

import { useInFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import {
  GUESSED_PLIES,
  type GuessedMoves,
  likely,
  type LikelyMove,
  sharesInOrder,
} from '@/profile/habits';
import type { PersonGames } from '@/profile/person';
import type { Trained } from '@/profile/training';

import { habitGuesses, useEstimate, useHabitGuesses } from './habits';
import { getTrainedShares, getTraining, TrainedEstimate, trainedKey } from './training';

/**
 * What `person` would likely play after a line where none of their games is,
 * the likeliest first: as the network trained on them expects, or, with none,
 * from what they played in positions like it (`habitGuesses`).
 */
export const personGuesses =
  (ctrl: Controller, person: PersonGames) =>
  async (line: readonly Uci[]): Promise<readonly LikelyMove[]> => {
    const { trained } = await ctrl.fetchIfStale(getTraining, person);
    if (!trained) return habitGuesses(ctrl, person)(line);
    if (line.length >= GUESSED_PLIES) return [];
    const { shares } = await ctrl.fetchIfStale(getTrainedShares, trainedKey(trained, line));
    return likely(sharesInOrder(shares));
  };

/**
 * How likely `person` is to play each move where `line` leads, by the same as
 * `personGuesses`, for a list to show while `wanted`: none yet until the
 * networks have answered, and undefined where nothing tells, or one fails.
 */
export function useGuesses(
  person: PersonGames | undefined,
  line: readonly Uci[],
  wanted: boolean,
): GuessedMoves | undefined {
  const training = useDLE(getTraining, wanted && person ? person : null).data;
  const trained = wanted ? training?.trained : undefined;
  const byTraining = useTrainedGuesses(trained, line);
  const byHabits = useHabitGuesses(person, line, !!training && !trained);
  return trained ? byTraining : byHabits;
}

/** As `useHabitGuesses`, by the network of `trained`. */
function useTrainedGuesses(
  trained: Trained | undefined,
  line: readonly Uci[],
): GuessedMoves | undefined {
  const inFront = useInFront();
  const asked = line.length < GUESSED_PLIES ? trained : undefined;
  const key = asked ? trainedKey(asked, line) : null;
  const { error } = useDLE(getTrainedShares, inFront ? key : null);
  const shares = useQuery(TrainedEstimate, key)?.shares;
  const level = useEstimate(asked?.rating, line);
  const levelShares = level.data?.shares;
  const failed = !!error || !!level.error;
  return useMemo(() => {
    if (!asked || failed) return undefined;
    const guesses =
      shares && levelShares
        ? sharesInOrder(shares).map((move) => ({ ...move, level: levelShares[move.uci] ?? 0 }))
        : [];
    return { rating: asked.rating, trainedOn: asked.games, guesses };
  }, [asked, failed, shares, levelShares]);
}
