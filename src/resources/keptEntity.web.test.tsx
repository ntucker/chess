import { type Controller, DataProvider, useController, useDLE } from '@data-client/react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { lastStep } from '@/game/replay';

import { keepJudgements, useJudgements } from './judgements';
import { addMark, getProgress } from './progress';
import { getSavedSetups, unsaveSetup } from './savedSetups';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const START = lastStep([]).key;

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

/** The store, and what `Reader` read of it, the newest last. */
const controllers: Controller[] = [];
const reads: unknown[] = [];
function Reader({ use }: { readonly use: () => unknown }) {
  controllers.push(useController());
  reads.push(use());
  return null;
}

it.each([
  [
    'progress',
    () => useDLE(getProgress).data?.['caro-kann']?.seen,
    () => controllers.at(-1)!.fetch(addMark, { lesson: 'caro-kann', mark: 'seen', key: START }),
  ],
  [
    'saved set-ups',
    () => useDLE(getSavedSetups).data?.lessons,
    () => controllers.at(-1)!.fetch(unsaveSetup, { lesson: 'caro-kann', key: START }),
  ],
  [
    'judgements',
    useJudgements,
    () =>
      controllers.at(-1)!.fetch(keepJudgements, { move: { before: 0.5, loss: 0, best: 'e7e5' } }),
  ],
])('still has the %s changed long before', async (_, use, change) => {
  const show = async (shown: boolean, after: number) => {
    await act(async () =>
      root.render(<DataProvider>{shown ? <Reader use={use} /> : null}</DataProvider>),
    );
    await act(async () => jest.advanceTimersByTimeAsync(after));
  };
  await show(true, 1000);
  await act(async () => void (await change()));
  const changed = reads.at(-1);
  expect(changed).toBeDefined();
  // Longer than the store keeps what nothing shows.
  await show(false, 11 * 60_000);
  await show(true, 1000);
  expect(reads.at(-1)).toEqual(changed);
});
