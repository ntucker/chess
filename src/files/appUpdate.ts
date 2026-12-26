import * as Updates from 'expo-updates';

/**
 * Whether this build looks for updates itself: only the published APK does
 * (app.config.ts). A web page gets them by loading again.
 */
export const UPDATES_ITSELF: boolean = Updates.isEnabled;

let atStart: Promise<boolean> | undefined;

/** Downloads the newest build before the store starts. The store's first `downloadUpdate` gets the answer. */
export function updateAtStart() {
  if (!UPDATES_ITSELF) return;
  atStart = download();
  // The store sees a failure; without a store, the next start looks again.
  atStart.catch(() => {});
}

/**
 * Downloads the newest build's code and assets (scripts/make-app-update.mjs),
 * only the files the phone lacks, which the app runs from its next start.
 * A build whose native side changed can't run in this app, so it is left
 * alone: true says its APK, already published, has to be installed.
 */
export function downloadUpdate(): Promise<boolean> {
  const answer = atStart ?? download();
  atStart = undefined;
  return answer;
}

async function download() {
  const { isAvailable, manifest } = await Updates.checkForUpdateAsync();
  if (!isAvailable) return false;
  // expo-updates would download it all the same, and never run it.
  if (!('runtimeVersion' in manifest && manifest.runtimeVersion === Updates.runtimeVersion))
    return true;
  await Updates.fetchUpdateAsync();
  return false;
}
