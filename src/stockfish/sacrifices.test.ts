import { describe, expect, it, jest } from '@jest/globals';

import type { Analysis } from '@/evaluation/evaluation';

import { watchSacrifices } from './sacrifices';

/** Watches the sacrifices after `line`: what its search was given, and what its watcher is told. */
function watching(line: readonly string[]) {
  const told: Analysis[] = [];
  const search = jest.fn((_only: readonly string[]) => () => {});
  const watcher = { update: (analysis: Analysis) => void told.push(analysis), fail: () => {} };
  const stop = watchSacrifices(line, watcher, search);
  return { told, search, stop };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('watchSacrifices', () => {
  it('searches the sacrifices alone', () => {
    const { search } = watching(['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0][0]).toContain('f3e5');
    expect(search.mock.calls[0][0]).not.toContain('f1b5');
  });

  it('answers final with no line where there are none, searching nothing', async () => {
    const { told, search } = watching([]);
    await settled();
    expect(told).toEqual([{ lines: [], depth: 0, final: true }]);
    expect(search).not.toHaveBeenCalled();
  });

  it('tells nothing once stopped', async () => {
    const { told, stop } = watching([]);
    stop();
    await settled();
    expect(told).toEqual([]);
  });
});
