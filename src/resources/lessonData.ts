import { readAsset } from '@/files/readAsset';

/**
 * The data in a lesson file, from what its `import()` gave: on Android its
 * asset's id (metro.transform.js).
 */
export async function lessonData(file: unknown): Promise<unknown> {
  const asset = await readAsset(file as number);
  return JSON.parse(await asset.text());
}
