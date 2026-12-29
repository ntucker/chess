import { readAsset } from './readAsset';

/** The bytes of a file bundled with the app (`require`d). */
export const assetBytes = async (module: number): Promise<ArrayBuffer> =>
  (await readAsset(module)).arrayBuffer();
