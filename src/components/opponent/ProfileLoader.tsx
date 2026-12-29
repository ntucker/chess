import { useController, useDLE } from '@data-client/react';
import { useEffect, useEffectEvent, useRef } from 'react';

import { ownNames } from '@/accounts/accounts';
import { accountsOf } from '@/profile/person';
import { type ProfileId, profileKey } from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import { useHabitsLoading } from '@/resources/habits';
import { forgetProfile, type Profile, usePerson, useProfileLoading } from '@/resources/profiles';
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
  const person = usePerson(useSettings().profile);
  useRetry(useHabitsLoading(person));
  useForgetting();
  return person?.accounts.map((account) => (
    <AccountLoader key={profileKey(account)} account={account} />
  ));
}

/** Loads one account's games: beside the others', so a site that is down holds back only its own. */
function AccountLoader({ account }: { readonly account: Profile }) {
  useRetry(useProfileLoading(account));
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
 * Takes an account's games off the device once the learner names it nowhere:
 * neither as someone's they practise against (`Settings.people`) nor as their own, by a name
 * typed (`Settings.mine`) or an account. Signing out counts too, and so does
 * correcting the chess.com name on Import: the games load again if it comes back.
 */
function useForgetting() {
  const ctrl = useController();
  const { people, mine } = useSettings();
  const accounts = useDLE(getAccounts).data;
  // Only what was named here before: the settings may still be on their way.
  const before = useRef<readonly ProfileId[]>([]);
  useEffect(() => {
    const theirs = people.flatMap(accountsOf);
    if (!accounts) {
      // Those removed before the accounts are read go once they are.
      before.current = [...before.current, ...theirs, ...mine];
      return;
    }
    const named = [...theirs, ...ownNames(mine, accounts)];
    for (const id of before.current) {
      if (!named.some(isPerson(id))) void ctrl.fetch(forgetProfile, id);
    }
    before.current = named;
  }, [ctrl, people, mine, accounts]);
}
