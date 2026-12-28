import { useEffect, useEffectEvent } from 'react';

import { useProfile, useProfileLoading } from '@/resources/profiles';
import { useSettings } from '@/settings/SettingsProvider';
import { RETRY_AFTER_MS } from '@/sites/answer';

/**
 * Loads the games of the person the opponent plays as, wherever in the app
 * the learner is and whether or not their choice shows (`ProfileChoice`,
 * which shows how it goes). A page that fails is asked for again after a
 * minute. Draws nothing.
 */
export function ProfileLoader() {
  const { error, retry } = useProfileLoading(useProfile(useSettings().profile));
  const retryNow = useEffectEvent(() => void retry());
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(retryNow, RETRY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [error]);
  return null;
}
