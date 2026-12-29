import { useSyncExternalStore } from 'react';

import type { TunerEvents } from './startTuner';
import type { TunerRequest } from './tuner.worker';

/** A network being tuned, for `TunerHost` to run. */
export interface TunerJob extends TunerEvents {
  /** Tells it from the one before. */
  readonly id: number;
  readonly request: TunerRequest;
}

let job: TunerJob | undefined;
let nextId = 0;
const listeners = new Set<() => void>();

function setJob(next: TunerJob | undefined) {
  job = next;
  for (const listener of listeners) listener();
}

/**
 * Tunes a network to a player's moves (`tune`), off every thread the app draws
 * with, and answers with the new one's .bin file. It takes minutes, telling
 * `onProgress` how far it is, from 0 to 1. Aborting `signal` stops it, and it
 * fails. One at a time. On Android `TunerHost` runs it in a web view, since
 * the app's own JavaScript engine has no WebAssembly; the web needs no host
 * (tuner.web.ts).
 */
export const tuneNetwork = (
  request: TunerRequest,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<ArrayBuffer> => {
  const id = nextId++;
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const stop = () => reject(new Error('Stopped'));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop);
    setJob({
      id,
      request,
      // The web view can still tell of some after it was stopped, until it closes.
      onProgress: (done) => {
        if (job?.id === id) onProgress(done);
      },
      onTuned: resolve,
      onError: (message) => reject(new Error(message)),
    });
  }).finally(() => {
    // Another may have started since this one was stopped.
    if (job?.id === id) setJob(undefined);
  });
};

/** The network to tune now, if any. */
export const useTunerJob = (): TunerJob | undefined =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => job,
    () => undefined,
  );
