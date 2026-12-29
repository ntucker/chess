import { afterEach, expect, it, jest } from '@jest/globals';

import { atOnce, inSlices, SLICE_MS } from './slices';

/** Three steps, two of which use up a slice, noted in `done` as they are taken. */
function* threeSteps(done: number[]) {
  for (const step of [1, 2, 3]) {
    jest.advanceTimersByTime(SLICE_MS * 0.75);
    done.push(step);
    yield;
  }
  return 'all of it';
}

afterEach(() => {
  jest.useRealTimers();
});

it('does every step at once and gives what they come to', () => {
  jest.useFakeTimers();
  const done: number[] = [];
  expect(atOnce(threeSteps(done))).toBe('all of it');
  expect(done).toEqual([1, 2, 3]);
});

it('stops between steps once a slice is used up, and goes on after a frame could draw', async () => {
  jest.useFakeTimers();
  const done: number[] = [];
  const work = inSlices(threeSteps(done));
  expect(done).toEqual([1, 2]);
  await jest.advanceTimersByTimeAsync(0);
  expect(done).toEqual([1, 2, 3]);
  await expect(work).resolves.toBe('all of it');
});

it('does no more once it is stopped', async () => {
  jest.useFakeTimers();
  const done: number[] = [];
  const stop = new AbortController();
  const work = inSlices(threeSteps(done), stop.signal);
  stop.abort();
  const failed = expect(work).rejects.toThrow('Stopped');
  await jest.advanceTimersByTimeAsync(0);
  await failed;
  expect(done).toEqual([1, 2]);
});
