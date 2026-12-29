/**
 * Several engines as one (`enginePool`), for Stockfish in Node (./stockfish.ts):
 * one queue, first come first served, over every free engine.
 */
import type { WatchOptions } from '@/engine/uciEngine';
import { isFinal, type Watcher } from '@/evaluation/evaluation';

import { cpuTurns } from './cpuGate';

/**
 * Watches the position after `line` as `UciEngine.watch` does, with only its
 * `ranks` and `only` options: which position goes first is the pool's queue, not the engine's.
 */
export type PoolWatch = (
  line: readonly string[],
  watcher: Watcher,
  options?: Pick<WatchOptions, 'ranks' | 'only'>,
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
  const turns = cpuTurns(engines);
  /** What stops each watch not yet final, failed or stopped. */
  const open = new Set<() => void>();
  const watch: PoolWatch = (line, watcher, options) => {
    let held: PoolEngine | undefined;
    let unwatch: (() => void) | undefined;
    const done = () => {
      if (held) turns.give(held);
      held = undefined;
      open.delete(stop);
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
    let leave = () => {};
    function stop() {
      leave();
      unwatch?.();
      done();
    }
    open.add(stop);
    leave = turns.take(start);
    return stop;
  };
  return {
    watch,
    // Each watch first, so its engine and CPU slot go back before the engines stop.
    stop() {
      for (const stopWatch of [...open]) stopWatch();
      engines.forEach((engine) => engine.stop());
    },
  };
}
