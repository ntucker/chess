import { type Controller, DataProvider, useController, useDLE } from '@data-client/react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { lastStep } from '@/game/replay';
import { uciLine } from '@/lesson/lesson.fixture';
import { savedKey, type SavedSetup } from '@/opportunity/saved';
import { positionHash } from '@/progress/progress';

import { keepJudgements, useJudgements } from './judgements';
import { addMark, getProgress } from './progress';
import { getSavedSetups, saveSetup, unsaveSetup } from './savedSetups';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const START = lastStep([]).key;

/** A set-up the learner saved, entered by `line`, whose measure found no trap. */
const setupAt = (...line: string[]): SavedSetup => ({
  line: uciLine(...line),
  source: { from: 'maia', rating: 1500 },
  reach: 0.4,
  trapped: 0,
  gain: 0,
  lines: [],
  measured: true,
});
const KEPT = setupAt('e4', 'c6', 'd4', 'd5');
const REMOVED = setupAt('e4', 'c6');
const JUDGED = { before: 0.5, loss: 0, best: 'e7e5' };

let root: Root;
beforeEach(() => {
  jest.useFakeTimers();
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  localStorage.clear();
  jest.useRealTimers();
});

/** Shows what `use` reads, and hands out the store. */
function Reader({
  use,
  onRead,
}: {
  readonly use: () => unknown;
  readonly onRead: (read: unknown, ctrl: Controller) => void;
}) {
  onRead(use(), useController());
  return null;
}

it.each([
  [
    'progress',
    () => useDLE(getProgress).data?.['caro-kann']?.seen,
    async (ctrl: Controller) => {
      await ctrl.fetch(addMark, { lesson: 'caro-kann', mark: 'seen', key: START });
    },
    [positionHash(START)],
  ],
  [
    'saved set-ups',
    () => useDLE(getSavedSetups).data?.lessons['caro-kann']?.map(savedKey),
    async (ctrl: Controller) => {
      const lesson = 'caro-kann';
      for (const setup of [KEPT, REMOVED]) await ctrl.fetch(saveSetup, { lesson, setup });
      await ctrl.fetch(unsaveSetup, { lesson, key: savedKey(REMOVED) });
    },
    [savedKey(KEPT)],
  ],
  [
    'judgements',
    useJudgements,
    async (ctrl: Controller) => {
      await ctrl.fetch(keepJudgements, { move: JUDGED });
    },
    { move: JUDGED },
  ],
])('still has the %s changed long before', async (_, use, change, changed) => {
  let read: unknown;
  let ctrl!: Controller;
  const onRead = (now: unknown, controller: Controller) => {
    read = now;
    ctrl = controller;
  };
  const show = async (shown: boolean, after: number) => {
    read = undefined;
    await act(async () =>
      root.render(
        <DataProvider>{shown ? <Reader use={use} onRead={onRead} /> : null}</DataProvider>,
      ),
    );
    await act(async () => jest.advanceTimersByTimeAsync(after));
  };
  await show(true, 1000);
  await act(async () => change(ctrl));
  expect(read).toEqual(changed);
  // Longer than the store keeps what nothing shows.
  await show(false, 11 * 60_000);
  await show(true, 1000);
  expect(read).toEqual(changed);
});
