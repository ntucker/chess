import { storageKey } from '@/context/storage';

const open = () => caches.open(storageKey('saved'));

/** A cache keeps answers by address: these are of a site there isn't. */
const SITE = 'https://saved.invalid/';

/** `readSavedFile` of savedFile.ts. */
export async function readSavedFile(name: string): Promise<ArrayBuffer | undefined> {
  const kept = await (await open()).match(SITE + name);
  return kept?.arrayBuffer();
}

/** `writeSavedFile` of savedFile.ts. */
export const writeSavedFile = async (name: string, bytes: ArrayBuffer): Promise<void> =>
  (await open()).put(SITE + name, new Response(bytes));

/** `removeSavedFile` of savedFile.ts. */
export async function removeSavedFile(name: string): Promise<void> {
  await (await open()).delete(SITE + name);
}

/** `savedFiles` of savedFile.ts. */
export async function savedFiles(): Promise<readonly string[]> {
  try {
    const kept = await (await open()).keys();
    return kept.map(({ url }) => url.slice(SITE.length));
  } catch {
    // Blocked, or there is no cache, as on a page not served over https: nothing was kept.
    return [];
  }
}
