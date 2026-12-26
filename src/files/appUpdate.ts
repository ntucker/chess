import * as Updates from 'expo-updates';

/**
 * Whether this build looks for updates itself: the published APK does. A
 * development build runs the dev server's code, a Google Play build gets its
 * updates from Play (app.config.ts), and a web page from loading again.
 */
export const UPDATES_ITSELF: boolean = Updates.isEnabled;

/**
 * Downloads the newest build's code and assets (scripts/make-app-update.mjs),
 * only the files the phone lacks, which the app runs from its next start.
 * A build whose native side changed can't run in this app, so it is left
 * alone: true says its APK, already published, has to be installed.
 */
export async function downloadUpdate(): Promise<boolean> {
  const { isAvailable, manifest } = await Updates.checkForUpdateAsync();
  if (!isAvailable) return false;
  // expo-updates would download it all the same, and never run it.
  if (!('runtimeVersion' in manifest && manifest.runtimeVersion === Updates.runtimeVersion))
    return true;
  await Updates.fetchUpdateAsync();
  return false;
}
