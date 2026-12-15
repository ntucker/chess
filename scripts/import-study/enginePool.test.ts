import { afterEach, describe, expect, it } from '@jest/globals';

import type { Analysis, Watcher } from '@/evaluation/evaluation';

import { cpuGate, limitCpu } from './cpuGate';
import { enginePool, type PoolEngine } from './enginePool';

const sketch: Analysis = { lines: [], depth: 12, final: false };
const final: Analysis = { lines: [], depth: 20, final: true };

/** An engine that searches whatever it is handed until the test answers it. */
function fakeEngine() {
  const searching: { line: string; watcher: Watcher; stopped: boolean }[] = [];
  const engine: PoolEngine = {
    watch(line, watcher) {
      const search = { line: line.join(' '), watcher, stopped: false };
      searching.push(search);
      return () => {
        search.stopped = true;
      };
    },
    stop() {},
  };
  return { engine, searching };
}

const updates = () => {
  const seen: Analysis[] = [];
  const errors: Error[] = [];
  const watcher: Watcher = { update: (a) => seen.push(a), fail: (e) => errors.push(e) };
  return { seen, errors, watcher };
};

afterEach(() => limitCpu(undefined));

describe('enginePool', () => {
  it('runs a watch on the next free engine once the one before it is final', () => {
    const one = fakeEngine();
    const pool = enginePool([one.engine]);
    const first = updates();
    const second = updates();
    pool.watch(['e2e4'], first.watcher);
    pool.watch(['d2d4'], second.watcher);
    expect(one.searching.map(({ line }) => line)).toEqual(['e2e4']);
    one.searching[0].watcher.update(sketch);
    expect(one.searching).toHaveLength(1);
    one.searching[0].watcher.update(final);
    expect(first.seen).toEqual([sketch, final]);
    expect(one.searching.map(({ line }) => line)).toEqual(['e2e4', 'd2d4']);
  });

  it('searches side by side on several engines, first asked first served', () => {
    const [a, b] = [fakeEngine(), fakeEngine()];
    const pool = enginePool([a.engine, b.engine]);
    for (const line of [['e2e4'], ['d2d4'], ['c2c4']]) pool.watch(line, updates().watcher);
    expect([a.searching.length, b.searching.length]).toEqual([1, 1]);
    b.searching[0].watcher.fail(new Error('crashed'));
    expect(b.searching.map(({ line }) => line)).toEqual(['d2d4', 'c2c4']);
  });

  it('frees the engine when a watch stops, and never starts one stopped in the queue', () => {
    const one = fakeEngine();
    const pool = enginePool([one.engine]);
    const stopFirst = pool.watch(['e2e4'], updates().watcher);
    const stopSecond = pool.watch(['d2d4'], updates().watcher);
    pool.watch(['c2c4'], updates().watcher);
    stopSecond();
    stopFirst();
    expect(one.searching[0].stopped).toBe(true);
    expect(one.searching.map(({ line }) => line)).toEqual(['e2e4', 'c2c4']);
  });

  it("gives back a stopped pool's CPU slots, so another pool's watches run", () => {
    limitCpu(cpuGate(1));
    const [a, b] = [fakeEngine(), fakeEngine()];
    const stopping = enginePool([a.engine]);
    const other = enginePool([b.engine]);
    stopping.watch(['e2e4'], updates().watcher);
    other.watch(['d2d4'], updates().watcher);
    expect(b.searching).toEqual([]);
    stopping.stop();
    expect(a.searching[0].stopped).toBe(true);
    expect(b.searching.map(({ line }) => line)).toEqual(['d2d4']);
  });
});
