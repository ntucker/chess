/// <reference lib="webworker" />
import { startGradient } from './gradient';
import gradientWasm from './gradient.wasm';
import { tune, type Tuning } from './tune';

// Runs outside Metro's bundles: `yarn maia-workers` packs it with all it imports into
// one script, assets/maia/tuner.js.txt, which startTuner.ts starts.

/** What the worker is asked, once: to tune the network in a .bin file. */
export interface TunerRequest extends Tuning {
  readonly network: ArrayBuffer;
}

export type TunerResponse = { readonly done: number } | { readonly network: ArrayBuffer };

self.onmessage = async ({ data }: MessageEvent<TunerRequest>) => {
  const respond = (response: TunerResponse, transfer: Transferable[] = []) =>
    self.postMessage(response, transfer);
  try {
    const { network, ...tuning } = data;
    const tuned = tune(await startGradient(gradientWasm), network, tuning, (done) =>
      respond({ done }),
    );
    respond({ network: tuned }, [tuned]);
  } catch (error) {
    // Outside the promise, so that it reaches the worker's `onerror`.
    setTimeout(() => {
      throw error;
    });
  }
};
