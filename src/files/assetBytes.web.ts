import { assetUrl } from './assetUrl';
import { fetchOk } from './fetchOk';

/** The bytes of a file bundled with the app (`require`d), which the browser keeps after the first time. */
export const assetBytes = async (module: number): Promise<ArrayBuffer> =>
  (await fetchOk(assetUrl(module))).arrayBuffer();
