export interface ScriptWorker {
  readonly worker: Worker;
  /** Ends it and frees its script. */
  stop(): void;
}

/**
 * Starts a Web Worker from the text of its `script` (assets/maia/*.js.txt).
 * From a Blob, since Android's web view, where this runs too, can't start a
 * worker from the app's files. This function may only use the DOM.
 */
export function startScript(script: string): ScriptWorker {
  const address = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
  const free = () => URL.revokeObjectURL(address);
  try {
    const worker = new Worker(address);
    return {
      worker,
      stop() {
        worker.terminate();
        free();
      },
    };
  } catch (error) {
    free();
    throw error;
  }
}
