import { readAsset } from '@/files/readAsset';

/**
 * The data in the lesson file `file`, what its `import()` gave: on Android
 * the id of an asset, read and parsed here; on the web the data itself
 * (lessonData.web.ts). metro.transform.js decides which.
 */
export async function lessonData(file: unknown): Promise<unknown> {
  const asset = await readAsset(file as number);
  return JSON.parse(await asset.text());
}
