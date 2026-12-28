import { useProfile, useProfileLoading } from '@/resources/profiles';
import { useSettings } from '@/settings/SettingsProvider';

/**
 * Loads the games of the person the opponent plays as, wherever in the app
 * the learner is and whether or not their choice shows (`ProfileChoice`,
 * which shows how it goes). Draws nothing.
 */
export function ProfileLoader() {
  useProfileLoading(useProfile(useSettings().profile));
  return null;
}
