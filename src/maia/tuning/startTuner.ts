import type { TunerRequest, TunerResponse } from './tuner.worker';

/** How a tuning goes: `done` from 0 to 1, then the tuned network's .bin file, or why it failed. */
export interface TunerEvents {
  onProgress(done: number): void;
  onTuned(network: ArrayBuffer): void;
  onError(message: string): void;
}

/**
 * Tunes a network in a Web Worker of its own, from `script`, the text of
 * assets/maia/tuner.js.txt, and returns how to stop it. A Blob, since
 * Android's web view, where this runs too, can't start a worker from the app's
 * files. It may only use the DOM.
 */
export function startTuner(
  script: string,
  request: TunerRequest,
  { onProgress, onTuned, onError }: TunerEvents,
): () => void {
  const address = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
  const worker = new Worker(address);
  const stop = () => {
    worker.terminate();
    URL.revokeObjectURL(address);
  };
  worker.onmessage = ({ data }: MessageEvent<TunerResponse>) => {
    if ('done' in data) return onProgress(data.done);
    stop();
    onTuned(data.network);
  };
  worker.onerror = (event) => {
    stop();
    onError(event.message || 'The tuner stopped');
  };
  worker.postMessage(request, [request.network]);
  return stop;
}
