// What the app remembers on the device, in localStorage (on Android,
// expo-sqlite provides it; see src/app/_layout.tsx). This file is the only
// code that touches it: the settings (SettingsProvider), lesson progress
// (src/resources/progress.ts), the learner's lichess sign-in
// (src/resources/accounts.ts), a web sign-in waiting for lichess's answer
// (src/lichess/oauth.ts), saved set-ups (src/resources/savedSetups.ts), the
// games of the learner and of each person they practise against
// (src/resources/profiles.ts), with what Maia made of that person's positions
// (src/resources/habits.ts) and which networks are trained on them
// (src/resources/training.ts), the players downloaded already trained
// (src/resources/savedPlayers.ts), and what Stockfish made of the learner's moves
// (src/resources/judgements.ts) are kept here. A network itself is a file
// (src/files/savedFile.ts).

// Pull request previews share the live site's origin, so their builds set a
// prefix (.github/workflows/web.yml) to keep their own saves.
const PREFIX = process.env.EXPO_PUBLIC_STORAGE_PREFIX ?? '';

/** The key `name` is saved under in this build. */
export const storageKey = (name: string) => `${PREFIX}${name}`;

/**
 * The key for `name`, which the app can work out again: when storage is full,
 * everything saved under such keys makes room for the next save, and lasts
 * only this visit.
 */
export const remakeableKey = (name: string) => `${REMAKEABLE}${name}`;
const REMAKEABLE = storageKey('remakeable/');

/**
 * JavaScript that reads the text saved under `key`, for a script in a web
 * page's head that runs before the app does (src/theme/schemeCss.ts). It
 * throws where storage is blocked.
 */
export const readStorageScript = (key: string) =>
  `localStorage.getItem(${JSON.stringify(key).replace(/</g, '\\u003c')})`;

// What could not be saved (storage blocked, for example in a private window,
// or full), or made room for something else, kept for this visit so later
// reads still see it.
const unsaved = new Map<string, string>();

/** The text saved under `key`, or null (or undefined) when there is none. */
export function readStorage(key: string) {
  if (unsaved.has(key)) return unsaved.get(key);
  try {
    return globalThis.localStorage?.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Calls `onChange` whenever another tab saves under `key`, or under any key
 * that starts with it where it ends in `/`, with the key saved under (the
 * web's `storage` event; native has one window) and whether that took it away,
 * though there may be something under it again by now, and returns how to stop.
 * What that tab saved replaces anything this visit could not save there.
 */
export function subscribeStorage(
  key: string,
  onChange: (changed: string, removed: boolean) => void,
) {
  if (process.env.EXPO_OS !== 'web') return () => {};
  const covers = (changed: string) =>
    key.endsWith('/') ? changed.startsWith(key) : changed === key;
  const onStorage = ({ key: changed, newValue }: StorageEvent) => {
    if (changed === null || !covers(changed)) return;
    unsaved.delete(changed);
    onChange(changed, newValue === null);
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/** Forgets what only this visit has under `key`, and leaves what is on the device. */
export function clearUnsaved(key: string) {
  unsaved.delete(key);
}

/** Forgets what is saved under `key`. */
export function clearStorage(key: string) {
  clearUnsaved(key);
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Blocked, so nothing was saved there.
  }
}

/** The keys on the device that start with `prefix`. */
export function storedKeys(prefix: string): string[] {
  try {
    const storage = globalThis.localStorage;
    const keys = Array.from({ length: storage?.length ?? 0 }, (_, at) => storage.key(at) ?? '');
    return keys.filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}

/**
 * Saves `text` under `key`, for this visit only when storage is blocked, or full of what can't be
 * made again. Answers whether it is on the device.
 */
export function writeStorage(key: string, text: string): boolean {
  const isSaved = save(key, text) || (makeRoom() && save(key, text));
  if (isSaved) unsaved.delete(key);
  else unsaved.set(key, text);
  return isSaved;
}

function save(key: string, text: string): boolean {
  try {
    globalThis.localStorage?.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Takes everything under a `remakeableKey` off the device, and says whether
 * there was any. This visit keeps it: two saves without room for both would
 * otherwise have each other made again without end.
 */
function makeRoom(): boolean {
  const remakeable = storedKeys(REMAKEABLE);
  for (const key of remakeable) {
    const text = readStorage(key);
    clearStorage(key);
    if (text) unsaved.set(key, text);
  }
  return remakeable.length > 0;
}

/**
 * The object saved as `text` (JSON), or an empty one when the text is damaged
 * or holds something else, so a reader can check each field it wants.
 */
export function parseStoredObject(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Whether `value` is a plain object, as JSON reads one: not null, not an array. */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `value`, read from what was saved, if it is one of `choices`. */
export const oneOf = <T>(choices: readonly T[], value: unknown) =>
  choices.find((choice) => choice === value);
