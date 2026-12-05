/**
 * Runs shared while they run: a caller asking for a key already started
 * waits for that run instead of starting `start` again, and once it settles
 * the next caller starts afresh. Example: a position asked about twice before
 * lichess answered is asked once.
 */
export function shareRunning<T>(): (key: string, start: () => Promise<T>) => Promise<T> {
  const running = new Map<string, Promise<T>>();
  return (key, start) => {
    let run = running.get(key);
    if (!run) {
      run = start().finally(() => running.delete(key));
      running.set(key, run);
    }
    return run;
  };
}
