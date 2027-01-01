import { clearStorage, storedKeys, writeStorage } from '@/context/storage';
import { removeSavedFile, savedFiles, writeSavedFile } from '@/files/savedFile';

/**
 * What the device keeps for good, or not at all: a file (src/files/savedFile.ts), with what is
 * known of it in storage. A file nothing in storage tells of is left over.
 */

/** The device has no room for a network or a player's games, or the browser keeps no files for the app, as in a private window. */
export class NoRoomError extends Error {
  constructor(cause?: unknown) {
    super('No room to keep it', { cause });
  }
}

/** Keeps `bytes` in the file `name`; rejects with a `NoRoomError` where they can't stay. */
export const keepFile = (name: string, bytes: ArrayBuffer) =>
  writeSavedFile(name, bytes).catch((cause: unknown) => {
    throw new NoRoomError(cause);
  });

/** Saves under `key` what is known of a file; throws a `NoRoomError` where it can't stay. */
export function keepKnown(key: string, text: string) {
  writeStorage(key, text);
  if (storedKeys(key).length) return;
  // Only this visit has it, which isn't enough for a file that stays.
  clearStorage(key);
  throw new NoRoomError();
}

/**
 * Takes the files that start with `prefix` and aren't among `known` off the device. They count for
 * nothing, so one that doesn't go is left for the next time, and what it is left over from is done
 * all the same.
 */
export async function clearLeftovers(prefix: string, known: readonly string[]) {
  try {
    const leftover = (await savedFiles()).filter(
      (name) => name.startsWith(prefix) && !known.includes(name),
    );
    await Promise.all(leftover.map(removeSavedFile));
  } catch (error) {
    console.error(error);
  }
}
