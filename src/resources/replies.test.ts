import { expect, it, jest } from '@jest/globals';

import { lineKeys } from '@/lesson/select';

import { game } from '@/profile/profile.fixture';
import type { Speed } from '@/import/game';
import { newProfile } from '@/profile/profile';

import { ExplorerCounts } from './explorer';
import { getPerson } from './profiles';
import { storedReplies } from './replies';
import { newController } from './testing';

// Maia runs in Android's web view, which Jest doesn't have; nothing here asks it.
jest.mock('@/maia/engine', () => ({ maiaExpects: jest.fn() }));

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

it("reads a person's own games, one of them enough, and leaves the rest to the estimate", async () => {
  const ctrl = newController();
  const ned = { site: 'lichess', name: 'Ned' } as const;
  const read = (line: string[], speed?: Speed) =>
    storedReplies(
      ctrl,
      { from: 'person', ...ned, speed, rating: 1500 },
      { line, key: lineKeys(line).at(-1)! },
      ctrl.getState(),
    );

  expect(read([])).toBeUndefined();
  const games = [game('white', 'e4', 'e5')];
  await ctrl.setResponse(getPerson, ned, { ...ned, accounts: [{ ...newProfile(ned), games }] });
  expect(read([])).toEqual({ shares: { e2e4: 1 }, ofGames: 1, thin: false });
  expect(read(['d2d4', 'd7d5'])).toMatchObject({ shares: {}, thin: true });
  // Their only game is a blitz one.
  expect(read([], 'blitz')).toMatchObject({ ofGames: 1 });
  expect(read([], 'rapid')).toMatchObject({ shares: {}, thin: true });
});
