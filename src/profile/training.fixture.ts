import { storageKey } from '@/context/storage';

import type { ProfileId } from './profile';
import { type Trained, TRAINING_VERSION, trainedText } from './training';

/**
 * Saves that a network, which started from Maia at `rating`, learned from `person`'s games.
 * Answers its name, which the device's files must have for it to count (`savedFiles`).
 */
export function saveTrained(person: ProfileId, rating: Trained['rating']): string {
  const network = 'trained-1';
  localStorage.setItem(
    storageKey(`training/${network}`),
    trainedText({
      network,
      version: TRAINING_VERSION,
      rating,
      games: 60,
      accounts: [{ ...person, since: 1, until: 2 }],
    }),
  );
  return network;
}
