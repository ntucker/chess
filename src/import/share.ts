import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';

/**
 * The address Android opens the app with when another app shares text to it
 * (expo-sharing's plugin in app.json). The text itself waits in expo-sharing,
 * not in the address.
 */
const SHARE = /^(?:[a-z][\w.+-]*:\/\/|\/)expo-sharing\/?$/i;

/**
 * Where the router goes for a share from another app, or `undefined` for any
 * other address: Import, with the shared text in its box, which finds a game's
 * link inside a message as well as reading a PGN. The share is taken, so
 * nothing reads it twice.
 */
export function sharePath(url: string): string | undefined {
  if (!SHARE.test(url)) return undefined;
  const text = getSharedPayloads()[0]?.value;
  clearSharedPayloads();
  return text ? `/import?q=${encodeURIComponent(text)}` : '/import';
}
