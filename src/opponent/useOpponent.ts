import { useDLE } from '@data-client/react';

import { profileRating } from '@/profile/profile';
import { usePlayedPerson } from '@/resources/profiles';
import { getTraining, useTrained } from '@/resources/training';
import { useKnownSettings, useSettings } from '@/settings/SettingsProvider';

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
  const { opponent } = useSettings();
  return useKnownOpponent() ?? opponent;
}

/**
 * `useOpponent`, or undefined until the remembered settings are read (`useKnownSettings`) and the
 * device has said whether a network is trained on the person chosen: for what must not be done for
 * the wrong one, such as starting an engine or changing the step set.
 */
export function useKnownOpponent(): Opponent | undefined {
  const settings = useKnownSettings();
  const { data, error } = useDLE(getTraining, settings?.profile ?? null);
  if (!settings || (settings.profile && !data && !error)) return undefined;
  return data?.trained?.rating ?? settings.opponent;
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
