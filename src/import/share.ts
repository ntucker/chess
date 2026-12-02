import { File } from 'expo-file-system';
import { getSharedPayloads, type SharePayload } from 'expo-sharing';

/**
 * The address Android opens the app with when another app shares text or a
 * file to it (expo-sharing's plugin in app.json). What was shared waits in
 * expo-sharing, not in the address. Any scheme matches: the app opens only
 * with its own, and the plugin picks it.
 */
const SHARE_ADDRESS = /^(?:[a-z][\w.+-]*:\/\/|\/)expo-sharing\/?$/i;

/**
 * Where the router goes for a share from another app, or `undefined` for any
 * other address: Import, with the shared text or the shared file's text in
 * its box (`?text=`, as the web app's share target sends it), which finds a
 * game's link inside a message as well as reading a PGN. It only reads the
 * share, so the router may ask again for the same address (as after a
 * JavaScript reload) and get the same page; the next share replaces it.
 * Only a share waits for a promise: other addresses keep routing at once.
 */
export function sharePath(url: string): Promise<string> | undefined {
  if (!SHARE_ADDRESS.test(url)) return undefined;
  return sharedText(getSharedPayloads()[0]).then((text) =>
    text ? `/import?text=${encodeURIComponent(text)}` : '/import',
  );
}

/**
 * A share's text: the text itself, or the text of the file it points to (a
 * `.pgn`, as a file manager or lichess's tournament download shares one).
 * A file the app can no longer read, as after a restart drops its permission,
 * shares nothing.
 */
async function sharedText(payload: SharePayload | undefined): Promise<string | undefined> {
  if (!payload) return undefined;
  if (payload.shareType === 'text' || payload.shareType === 'url') return payload.value;
  try {
    return await new File(payload.value).text();
  } catch {
    return undefined;
  }
}
