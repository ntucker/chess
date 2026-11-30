import { getSharedPayloads } from 'expo-sharing';

/**
 * The address Android opens the app with when another app shares text to it
 * (expo-sharing's plugin in app.json). The text itself waits in expo-sharing,
 * not in the address. Any scheme matches: the app opens only with its own, and
 * the plugin picks it.
 */
const SHARE_ADDRESS = /^(?:[a-z][\w.+-]*:\/\/|\/)expo-sharing\/?$/i;

/**
 * Where the router goes for a share from another app, or `undefined` for any
 * other address: Import, with the shared text in its box (`?text=`, as the web
 * app's share target sends it), which finds a game's link inside a message as
 * well as reading a PGN. It only reads the share, so the router may ask again
 * for the same address (as after a JavaScript reload) and get the same page;
 * the next share replaces it.
 */
export function sharePath(url: string): string | undefined {
  if (!SHARE_ADDRESS.test(url)) return undefined;
  const text = getSharedPayloads()[0]?.value;
  return text ? `/import?text=${encodeURIComponent(text)}` : '/import';
}
