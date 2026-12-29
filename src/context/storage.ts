// What the app remembers on the device, in localStorage (on Android,
// expo-sqlite provides it; see src/app/_layout.tsx). This file is the only
// code that touches it: the settings (SettingsProvider), lesson progress
// (src/resources/progress.ts), the learner's lichess sign-in
// (src/resources/accounts.ts), a web sign-in waiting for lichess's answer
// (src/lichess/oauth.ts), saved set-ups (src/resources/savedSetups.ts) and the
// games of each person the learner practises against
// (src/resources/profiles.ts) are kept here.

// Pull request previews share the live site's origin, so their builds set a
// prefix (.github/workflows/web.yml) to keep their own saves.
const PREFIX = process.env.EXPO_PUBLIC_STORAGE_PREFIX ?? '';

/** The key `name` is saved under in this build. */
export const storageKey = (name: string) => `${PREFIX}${name}`;

/**
 * JavaScript that reads the text saved under `key`, for a script in a web
 * page's head that runs before the app does (src/theme/schemeCss.ts). It
 * throws where storage is blocked.
 */
export const readStorageScript = (key: string) =>
  `localStorage.getItem(${JSON.stringify(key).replace(/</g, '\\u003c')})`;

// What could not be saved (storage blocked, for example in a private window,
// or full), kept for this visit so later reads still see it.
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
 * web's `storage` event; native has one window), and returns how to stop.
 * What that tab saved replaces anything this visit could not save there.
 */
export function subscribeStorage(key: string, onChange: (changed: string) => void) {
  if (process.env.EXPO_OS !== 'web') return () => {};
  const covers = (changed: string) =>
    key.endsWith('/') ? changed.startsWith(key) : changed === key;
  const onStorage = ({ key: changed }: StorageEvent) => {
    if (changed === null || !covers(changed)) return;
    unsaved.delete(changed);
    onChange(changed);
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/** Forgets what is saved under `key`. */
export function clearStorage(key: string) {
  unsaved.delete(key);
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Blocked, so nothing was saved there.
  }
}

/** Every key saved under that starts with `prefix`. */
export function storedKeys(prefix: string): string[] {
  try {
    const storage = globalThis.localStorage;
    const keys = Array.from({ length: storage?.length ?? 0 }, (_, at) => storage.key(at) ?? '');
    return keys.filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}

/** The key whose save to give up next for `key`'s when storage is full, if there is one (`giveUpWhenFull`). */
let spareFor: (key: string) => string | undefined = () => undefined;

/**
 * Names what a full storage may lose, one key at a time, so that `writeStorage`
 * has room for the rest: something the app can load again.
 */
export function giveUpWhenFull(spare: typeof spareFor) {
  spareFor = spare;
}

/** Saves `text` under `key`, for this visit only when storage is blocked, or full with nothing to give up. */
export function writeStorage(key: string, text: string) {
  try {
    globalThis.localStorage?.setItem(key, text);
    unsaved.delete(key);
  } catch {
    const spare = spareFor(key);
    if (spare === undefined) {
      unsaved.set(key, text);
      return;
    }
    clearStorage(spare);
    writeStorage(key, text);
  }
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
