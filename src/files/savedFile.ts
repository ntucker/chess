import { Directory, File, Paths } from 'expo-file-system';

import { storageKey } from '@/context/storage';

const folder = new Directory(Paths.document, storageKey('saved'));

const fileOf = (name: string) => new File(folder, name);

/**
 * The bytes the device keeps under `name`, or undefined when there are none:
 * for what is too big to keep as text (src/context/storage.ts). A name is of
 * letters, digits and dashes. In the app's own folder, or on the web in the
 * browser's caches (savedFile.web.ts).
 */
export async function readSavedFile(name: string): Promise<ArrayBuffer | undefined> {
  const file = fileOf(name);
  return file.exists ? file.arrayBuffer() : undefined;
}

/** Keeps `bytes` under `name`; rejects when there is no room, or saving is blocked. */
export async function writeSavedFile(name: string, bytes: ArrayBuffer): Promise<void> {
  folder.create({ idempotent: true });
  await fileOf(name).write(bytes);
}

/** Forgets what is kept under `name`, if anything. */
export async function removeSavedFile(name: string): Promise<void> {
  const file = fileOf(name);
  if (file.exists) file.delete();
}

/** The names there is something kept under. */
export const savedFiles = async (): Promise<readonly string[]> =>
  folder.exists ? folder.list().map(({ name }) => name) : [];
