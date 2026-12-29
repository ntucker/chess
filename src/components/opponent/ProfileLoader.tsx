import { useEffect, useEffectEvent } from 'react';

import { profileKey } from '@/profile/profile';
import { useHabitsLoading } from '@/resources/habits';
import { type Profile, usePerson, useProfileLoading } from '@/resources/profiles';
import { useSettings } from '@/settings/SettingsProvider';
import { RETRY_AFTER_MS } from '@/sites/answer';

/**
 * Loads the games of the person the opponent plays as, and has Maia read them
 * for guesses at their moves, wherever in the app the learner is and whether
 * or not their choice shows (`ProfileChoice`, which shows how the loading
 * goes). What fails is asked for again after a minute. Draws nothing.
 */
export function ProfileLoader() {
  const person = usePerson(useSettings().profile);
  useRetry(useHabitsLoading(person));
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
