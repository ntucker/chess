import { useDLE } from '@data-client/react';

import type { MaiaRating } from '@/maia/ratings';
import type { PersonId } from '@/profile/person';
import { profileRating } from '@/profile/profile';
import type { Trained } from '@/profile/training';
import { usePlayedPerson } from '@/resources/profiles';
import { getTraining } from '@/resources/training';
import { useSettings } from '@/settings/SettingsProvider';

import type { Opponent } from './opponent';

/**
 * The opponent's step on the ladder: the one the learner set, or, with a network trained on the
 * person chosen, the Maia it started from, so the two agree. The step set before is back once the
 * training is forgotten.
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

/** A person whose moves a network trained on them guesses. */
export interface TrainedPerson {
  readonly name: string;
  /** Their latest rating on their site, at the pace that counts if they have one there; else the level the network started at. */
  readonly rating: number;
  /** The Maia the network started from. */
  readonly root: MaiaRating;
  /** How many of their games it learned from. */
  readonly games: number;
}

/** The person the opponent plays as, where a network trained on them does. */
export function useTrainedPerson(): TrainedPerson | undefined {
  const { profile } = useSettings();
  const trained = useTrained(profile);
  const person = usePlayedPerson(profile);
  if (!profile || !trained) return undefined;
  const rating = person && (profileRating(person.games) ?? profileRating(person.whole.games));
  return {
    name: profile.name,
    rating: rating ?? trained.rating,
    root: trained.rating,
    games: trained.games,
  };
}

const useTrained = (person: PersonId | undefined): Trained | undefined =>
  useDLE(getTraining, person ?? null).data?.trained;
