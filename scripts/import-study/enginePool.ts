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
 * `items` handed out first come first served: `take` gives `start` the next
 * free one, at once or when one is given back, and returns what takes it out
 * of the line; `give` hands an item back. Example: an engine per search.
 */
export function takeTurns<T>(items: readonly T[]) {
  const free = [...items];
  const waiting: ((item: T) => void)[] = [];
  return {
    take(start: (item: T) => void): () => void {
      const item = free.shift();
      if (item !== undefined) start(item);
      else waiting.push(start);
      return () => {
        const queued = waiting.indexOf(start);
        if (queued >= 0) waiting.splice(queued, 1);
      };
    },
    give(item: T) {
      const next = waiting.shift();
      if (next) next(item);
      else free.push(item);
    },
  };
}

/**
 * `engines` as one: each watch waits for the next free engine, first come
 * first served, and holds it until its analysis is final, it fails, or it is
 * stopped.
 */
export function enginePool(engines: readonly PoolEngine[]) {
  const turns = takeTurns(engines);
  const watch: PoolWatch = (line, watcher, options) => {
    let held: PoolEngine | undefined;
    let unwatch: (() => void) | undefined;
    const done = () => {
      if (held) turns.give(held);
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
    // Stopped before an engine was free: it leaves the line.
    const leave = turns.take(start);
    return () => {
      leave();
      unwatch?.();
      done();
    };
  };
  return { watch, stop: () => engines.forEach((engine) => engine.stop()) };
}
