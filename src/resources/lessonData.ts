import { readAsset } from '@/files/readAsset';

/**
 * Whether a lesson downloads, so loading one before it opens saves a wait. On
 * Android it's already on the device, and reading it holds up the app.
 */
export const LESSONS_DOWNLOAD: boolean = false;

/**
 * The data in a lesson file, from what its `import()` gave: on Android its
 * asset's id (metro.transform.js).
 */
export async function lessonData(file: unknown): Promise<unknown> {
  const asset = await readAsset(file as number);
  return JSON.parse(await asset.text());
}
