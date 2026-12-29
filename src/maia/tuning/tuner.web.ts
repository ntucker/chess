import { assetUrl } from '@/files/assetUrl';
import { fetchOk } from '@/files/fetchOk';
import { explainLoadFailure } from '@/files/newVersion';

import { TUNER } from './files';
import { startTuner } from './startTuner';
import type { TunerRequest } from './tuner.worker';

/** `tuneNetwork` of tuner.ts, in a Web Worker. */
export async function tuneNetwork(
  request: TunerRequest,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const script = await fetchOk(assetUrl(TUNER), { signal })
    .then((file) => file.text())
    .catch(async (error: unknown) => {
      throw await explainLoadFailure(error);
    });
  return new Promise((resolve, reject) => {
    const stop = startTuner(script, request, {
      onProgress,
      onTuned: resolve,
      onError: (message) => reject(new Error(message)),
    });
    signal.addEventListener('abort', () => {
      stop();
      reject(new Error('Stopped'));
    });
  });
}
