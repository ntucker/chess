import type { Controller } from '@data-client/react';

import type { Uci } from '@/lesson/lesson';
import { type Guess, GUESSED_PLIES, likely } from '@/profile/habits';
import type { PersonGames } from '@/profile/person';
import { trainedGuesses } from '@/profile/training';

import { habitGuesses } from './habits';
import { getTrainedShares, getTraining, trainedKey } from './training';

/**
 * What `person` would likely play after a line where none of their games is,
 * the likeliest first: as the network trained on them expects, or, with none,
 * from what they played in positions like it (`habitGuesses`).
 */
export const personGuesses =
  (ctrl: Controller, person: PersonGames) =>
  async (line: readonly Uci[]): Promise<readonly Guess[]> => {
    const { trained } = await ctrl.fetchIfStale(getTraining, person);
    if (!trained) return habitGuesses(ctrl, person)(line);
    if (line.length >= GUESSED_PLIES) return [];
    const { shares } = await ctrl.fetchIfStale(getTrainedShares, trainedKey(trained, line));
    return likely(trainedGuesses(shares));
  };
