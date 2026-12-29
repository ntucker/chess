import { readStorage } from '@/context/storage';
import { parseProfile, type ProfileId, PROFILES, profileStorageKey } from '@/profile/profile';
import { inTurn } from '@/sites/turn';

/** The person's games kept under `key` now, which another tab may have changed; undefined when none are. */
export const savedUnder = (key: string) => parseProfile(readStorage(key) ?? '');

/** `id`'s games on the device now, as `savedUnder` reads them. */
export const savedProfile = (id: ProfileId) => savedUnder(profileStorageKey(id));

/**
 * Runs `work`, which changes what the device keeps of people (their games and
 * their habits): one change at a time in all tabs, so none writes over
 * another's, or brings back a person another removes. For everyone in one
 * turn, since one person's games may take another's place.
 */
export const changingProfiles = <T>(work: () => T) =>
  inTurn(`${PROFILES} change`, async () => work());
