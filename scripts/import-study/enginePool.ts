/**
 * Several engines as one (`enginePool`), for Stockfish in Node (./stockfish.ts):
 * one queue, first come first served, over every free engine.
 */
import type { WatchOptions } from '@/engine/uciEngine';
import { isFinal, type Watcher } from '@/evaluation/evaluation';

/**
 * Watches the position after `line` as `UciEngine.watch` does, with only its
 * `ranks` option: which position goes first is the pool's queue, not the engine's.
 */
export type PoolWatch = (
  line: readonly string[],
  watcher: Watcher,
  options?: Pick<WatchOptions, 'ranks'>,
) => () => void;

/** One engine: its watch (its own `UciEngine`, not the app's `liteStockfish`, so engines search side by side), and what stops it. */
export interface PoolEngine {
  readonly watch: PoolWatch;
  readonly stop: () => void;
}

/**
 * `engines` as one: each watch waits for the next free engine, first come
 * first served, and holds it until its analysis is final, it fails, or it is
 * stopped.
 */
export function enginePool(engines: readonly PoolEngine[]) {
  const free = [...engines];
  const waiting: ((engine: PoolEngine) => void)[] = [];
  const release = (engine: PoolEngine) => {
    const next = waiting.shift();
    if (next) next(engine);
    else free.push(engine);
  };
  const watch: PoolWatch = (line, watcher, options) => {
    let held: PoolEngine | undefined;
    let unwatch: (() => void) | undefined;
    const done = () => {
      if (held) release(held);
      held = undefined;
    };
    const start = (engine: PoolEngine) => {
      held = engine;
      unwatch = engine.watch(
        line,
        {
          update(analysis) {
            if (isFinal(analysis)) done();
            watcher.update(analysis);
          },
          fail(error) {
            done();
            watcher.fail(error);
          },
        },
        options,
      );
    };
    const engine = free.shift();
    if (engine) start(engine);
    else waiting.push(start);
    return () => {
      // Stopped before an engine was free: it leaves the queue.
      const queued = waiting.indexOf(start);
      if (queued >= 0) waiting.splice(queued, 1);
      unwatch?.();
      done();
    };
  };
  return { watch, stop: () => engines.forEach((engine) => engine.stop()) };
}
