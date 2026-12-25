import { expect, it, jest } from '@jest/globals';

import { lineKeys } from '@/lesson/select';

import { ExplorerCounts } from './explorer';
import { storedReplies } from './replies';
import { newController } from './testing';

// Maia runs on a worklet runtime, which Jest doesn't have; nothing here asks it.
jest.mock('@/maia/engine', () => ({ maiaShares: jest.fn() }));

it("works out a position's replies once until its counts change", async () => {
  const ctrl = newController();
  const spot = { line: [], key: lineKeys([])[0]! };
  const store = (band: number, e2e4: number) =>
    ctrl.set(
      ExplorerCounts,
      { band, position: spot.key },
      { band, position: spot.key, counts: { e2e4, d2d4: 100 }, total: e2e4 + 100 },
    );
  const read = () => storedReplies(ctrl, { from: 'lichess', band: 1400 }, spot, ctrl.getState());

  expect(read()).toBeUndefined();
  await store(1400, 300);
  const replies = read();
  expect(replies).toMatchObject({ shares: { e2e4: 0.75, d2d4: 0.25 } });

  await store(1600, 100);
  expect(read()).toBe(replies);

  await store(1400, 100);
  expect(read()).toMatchObject({ shares: { e2e4: 0.5, d2d4: 0.5 } });
});
