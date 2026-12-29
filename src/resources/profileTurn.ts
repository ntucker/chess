import { type ProfileId, profileStorageKey } from '@/profile/profile';
import { inTurn } from '@/sites/turn';

/**
 * Runs `work`, which changes what the device keeps of `id` (their games and
 * their habits): one change at a time in all tabs, so none writes over
 * another's, or brings back a person another removes.
 */
export const changingProfile = <T>(id: ProfileId, work: () => T) =>
  inTurn(`${profileStorageKey(id)} change`, async () => work());
