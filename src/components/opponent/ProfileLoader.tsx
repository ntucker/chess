import { useController, useDLE } from '@data-client/react';
import { useEffect, useEffectEvent, useRef } from 'react';

import { ownNames } from '@/accounts/accounts';
import type { ProfileId } from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import { useHabitsLoading } from '@/resources/habits';
import { forgetProfile, useProfile, useProfileLoading } from '@/resources/profiles';
import { isPerson } from '@/settings/settings';
import { useSettings } from '@/settings/SettingsProvider';
import { RETRY_AFTER_MS } from '@/sites/answer';

/**
 * Loads the games of the person the opponent plays as, and has Maia read them
 * for guesses at their moves, wherever in the app the learner is and whether
 * or not their choice shows (`ProfileChoice`, which shows how the loading
 * goes). What fails is asked for again after a minute. It also takes games off
 * the device once nobody needs them (`useForgetting`). Draws nothing.
 */
export function ProfileLoader() {
  const profile = useProfile(useSettings().profile);
  useRetry(useProfileLoading(profile));
  useRetry(useHabitsLoading(profile));
  useForgetting();
  return null;
}

function useRetry({
  error,
  retry,
}: {
  readonly error: Error | undefined;
  readonly retry: () => Promise<void>;
}) {
  const retryNow = useEffectEvent(() => void retry());
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(retryNow, RETRY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [error]);
}

/**
 * Takes a person's games off the device once the learner names them nowhere:
 * neither practises against them (`Settings.people`) nor is them, by a name
 * typed (`Settings.mine`) or an account. Signing out counts too, and so does
 * correcting the chess.com name on Import: the games load again if it comes back.
 */
function useForgetting() {
  const ctrl = useController();
  const { people, mine } = useSettings();
  const accounts = useDLE(getAccounts).data;
  // Only who was named here before: the settings may still be on their way.
  const before = useRef<readonly ProfileId[]>([]);
  useEffect(() => {
    if (!accounts) {
      // One removed before the accounts are read goes once they are.
      if (!before.current.length) before.current = [...people, ...mine];
      return;
    }
    const named = [...people, ...ownNames(mine, accounts)];
    for (const { site, name } of before.current) {
      const id = { site, name };
      if (!named.some(isPerson(id))) void ctrl.fetch(forgetProfile, id);
    }
    before.current = named;
  }, [ctrl, people, mine, accounts]);
}
