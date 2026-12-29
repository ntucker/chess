import { DataProvider, useController } from '@data-client/react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { uciLine } from '@/lesson/lesson.fixture';
import { parseHabits } from '@/profile/habits';
import type { ProfileGames } from '@/profile/profile';
import { game, profileOf } from '@/profile/profile.fixture';

import { habitGuesses, useHabitsLoading } from './habits';

/** Maia's shares: its level never plays 1...b5 anywhere. Every position is like every other of the same number of moves. */
const mockExpects = jest.fn(async (_rating: number, line: readonly string[]) => ({
  shares: { b7b5: 0.1, e7e5: 0.5, a7a6: 0.4 },
  fingerprint: Float32Array.from({ length: 64 }, (_, i) => (i === line.length ? 1 : 0)),
}));
jest.mock('@/maia/engine', () => ({
  maiaExpects: (rating: number, line: readonly string[]) => mockExpects(rating, line),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
/** What the loader last had in hand: its store, and why its last batch failed. */
const controllers: ReturnType<typeof useController>[] = [];
const failures: (Error | undefined)[] = [];

function Loader({ profile }: { readonly profile: ProfileGames }) {
  controllers.push(useController());
  failures.push(useHabitsLoading(profile).error);
  return null;
}

/** Shows `profile`'s loading until nothing more of it changes. */
async function load(profile: ProfileGames) {
  await act(async () =>
    root.render(
      <DataProvider>
        <Loader profile={profile} />
      </DataProvider>,
    ),
  );
  await settled();
}

/** Lets the store take in what is answered. */
const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

/** What `person` would play after `sans`. */
async function guess(person: ProfileGames, ...sans: string[]) {
  const guessed = habitGuesses(controllers.at(-1)!, person)(uciLine(...sans));
  await settled();
  return guessed;
}

const kept = () => parseHabits(localStorage.getItem('habits/lichess/ned') ?? '');

beforeEach(() => {
  localStorage.clear();
  mockExpects.mockClear();
  root = createRoot(document.createElement('div'));
});
afterEach(async () => act(async () => root.unmount()));

/** 1.a3, 1.a4, 1.b3 and so on, each met with 1...b5. */
const FIRST = ['a3', 'a4', 'b3', 'c3', 'c4', 'd3', 'd4', 'e3', 'e4', 'f3', 'f4', 'g3'];
/** Longer than one batch: 72 positions of theirs as Black. */
const NED = profileOf(
  ...FIRST.flatMap((san) =>
    ['h3', 'h4', 'Nh3', 'g4', 'b4'].map((second) => game('black', san, 'b5', second, 'Bb7')),
  ),
);

it('reads every position they moved in once, batch after batch, and keeps it', async () => {
  await load(NED);
  expect(mockExpects).toHaveBeenCalledTimes(72);
  expect(Object.keys(kept()!.readings)).toHaveLength(72);
  // The next visit reads nothing again.
  await act(async () => root.unmount());
  root = createRoot(document.createElement('div'));
  await load(NED);
  expect(mockExpects).toHaveBeenCalledTimes(72);
});

it('guesses the move they play in positions like a new one, and none before any is read', async () => {
  await load(profileOf());
  expect(await guess(NED, 'Nf3')).toEqual([]);
  await load(NED);
  const [likeliest] = await guess(NED, 'Nf3');
  expect(likeliest.uci).toBe('b7b5');
  // As White they have no game at all.
  expect(await guess(NED)).toEqual([]);
});

it('says when Maia fails, keeping what it read before', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockExpects.mockRejectedValueOnce(new Error('no network'));
  await load(NED);
  expect(failures.at(-1)?.message).toBe('no network');
  expect(kept()).toBeUndefined();
});
