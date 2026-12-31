import { useDLE } from '@data-client/react';

import { profileRating } from '@/profile/profile';
import { usePlayedPerson } from '@/resources/profiles';
import { getTraining, useTrained } from '@/resources/training';
import { useSettings } from '@/settings/SettingsProvider';

import type { Opponent } from './opponent';

/**
 * The opponent's step on the ladder: the one the learner set, or, with a network trained on the
 * person chosen, the Maia it started from. The step set before is back once the training is
 * forgotten.
 *
 * That Maia plays on where the network's guesses end (`GUESSED_PLIES`), since the network learned
 * only openings. Measured on 4 chess.com players, a network trained on 600 of each one's games, in
 * 8,731 positions past there of their next 120: that Maia's likeliest move was theirs 53.6% of the
 * time, and the network's 52.2%.
 */
export function useOpponent(): Opponent {
  const { opponent, profile } = useSettings();
  return useTrained(profile)?.rating ?? opponent;
}

/**
 * `useOpponent`, or undefined until the device has said whether a network is trained on the person
 * chosen: for what is costly to start for the wrong one, such as an engine's download.
 */
export function useKnownOpponent(): Opponent | undefined {
  const { profile } = useSettings();
  const { data, error } = useDLE(getTraining, profile ?? null);
  const opponent = useOpponent();
  return !profile || data || error ? opponent : undefined;
}

/**
 * How strong the person chosen is, where a network trained on them guesses their moves: their
 * latest rating on their site, at the pace that counts if they have one there, else the level the
 * network started at. Undefined where the learner sets the strength.
 */
export function useTrainedRating(): number | undefined {
  const { profile } = useSettings();
  const trained = useTrained(profile);
  const person = usePlayedPerson(profile);
  if (!trained) return undefined;
  const theirs = person && (profileRating(person.games) ?? profileRating(person.whole.games));
  return theirs ?? trained.rating;
}
