/**
 * Long work done as a generator that yields between its steps, so that a
 * caller can do it at once (`atOnce`) or, where someone is scrolling
 * meanwhile, a slice at a time (`inSlices`).
 */
export type Steps<Result> = Generator<undefined, Result>;

/** What `work` comes to, all its steps done now. */
export function atOnce<Result>(work: Steps<Result>): Result {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/**
 * What `work` comes to, its steps done a slice at a time between frames; a
 * step longer than a slice isn't cut. Once `stop` aborts, it does no more and fails.
 */
export async function inSlices<Result>(work: Steps<Result>, stop?: AbortSignal): Promise<Result> {
  let until = performance.now() + SLICE_MS;
  for (;;) {
    if (stop?.aborted) throw new Error('Stopped');
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() < until) continue;
    await new Promise((resolve) => setTimeout(resolve));
    until = performance.now() + SLICE_MS;
  }
}

/** How long a slice takes: half of a frame. */
export const SLICE_MS = 8;
