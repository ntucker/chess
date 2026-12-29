import { DataProvider, useController } from '@data-client/react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { uciLine } from '@/lesson/lesson.fixture';
import { parseHabits } from '@/profile/habits';
import { type ProfileGames, profileStorageKey, profileText } from '@/profile/profile';
import { game, profileOf } from '@/profile/profile.fixture';

import { habitGuesses, useGuesses, useHabitsLoading } from './habits';

/**
 * Maia's shares: people seldom play 1...b5 anywhere, and the higher their level the more they play 1...e5. To
 * one level, every position is like every other of as many moves; another level's fingerprints don't compare.
 */
const mockExpects = jest.fn(async (rating: number, line: readonly string[]) => ({
  shares: { b7b5: 0.1, e7e5: rating / 4000, a7a6: 0.9 - rating / 4000 },
  fingerprint: Float32Array.from({ length: 64 }, (_, i) =>
    i === line.length || i === 10 + rating / 100 ? 1 : 0,
  ),
}));
jest.mock('@/maia/engine', () => ({
  maiaExpects: (rating: number, line: readonly string[]) => mockExpects(rating, line),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
/** What the loader last had in hand: its store, and why its last batch failed. */
const controllers: ReturnType<typeof useController>[] = [];
const failures: (Error | undefined)[] = [];

/** What a list would show of the guesses after `asked`, once it is wanted; the latest last. */
const listed: ReturnType<typeof useGuesses>[] = [];
let asked: { readonly line: readonly string[]; readonly wanted: boolean };

function Loader({ profile }: { readonly profile: ProfileGames }) {
  controllers.push(useController());
  listed.push(useGuesses(profile, asked.line, asked.wanted));
  failures.push(useHabitsLoading(profile).error);
  return null;
}

/** Shows `profile`'s loading until nothing more of it changes. */
async function load(profile: ProfileGames) {
  localStorage.setItem(profileStorageKey(profile), profileText(profile));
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
  const guesses = habitGuesses(controllers.at(-1)!, person)(uciLine(...sans));
  await settled();
  return guesses;
}

const kept = () => parseHabits(localStorage.getItem('remakeable/habits/lichess/ned') ?? '');

beforeEach(() => {
  localStorage.clear();
  mockExpects.mockClear();
  controllers.length = 0;
  failures.length = 0;
  listed.length = 0;
  asked = { line: [], wanted: false };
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

it('guesses the move they play in positions like a new one', async () => {
  await load(NED);
  mockExpects.mockClear();
  const [likeliest] = await guess(NED, 'Nf3');
  expect(likeliest.uci).toBe('b7b5');
  // From their level, 1500, and the levels beside it.
  expect(mockExpects.mock.calls.map(([rating]) => rating)).toEqual([1500, 1400, 1600]);
});

it('guesses nothing where nothing tells: before a position is read, as White, or late in a game', async () => {
  await load(profileOf());
  expect(await guess(NED, 'Nf3')).toEqual([]);
  await load(NED);
  expect(await guess(NED)).toEqual([]);
  mockExpects.mockClear();
  const shuffle = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
  expect(await guess(NED, ...Array(8).fill(shuffle).flat(), 'Nf3')).toEqual([]);
  expect(mockExpects).not.toHaveBeenCalled();
});

it('gives a list every move, the same the opponent plays first', async () => {
  asked = { line: uciLine('Nf3'), wanted: true };
  await load(NED);
  const { rating, guesses } = listed.at(-1)!;
  expect(rating).toBe(1500);
  expect(guesses.map(({ uci }) => uci).sort()).toEqual(['a7a6', 'b7b5', 'e7e5']);
  expect(guesses[0]).toMatchObject({ uci: 'b7b5', played: expect.any(Number) });
  expect((await guess(NED, 'Nf3'))[0]).toEqual(guesses[0]);
  // Until they are in, it has none yet.
  expect(listed.find((guessed) => guessed)).toEqual({ rating: 1500, guesses: [] });
});

it('gives a list guesses once half of their positions are read, then only when all are', async () => {
  asked = { line: uciLine('Nf3'), wanted: true };
  const expects = mockExpects.getMockImplementation()!;
  const theirsRead = () =>
    mockExpects.mock.calls.filter(([, line]) => line.join() !== asked.line.join()).length;
  // Each batch waits for the test before its first position.
  let nextBatch = () => {};
  mockExpects.mockImplementation(async (rating, line) => {
    if (line.join() !== asked.line.join() && theirsRead() % 25 === 1)
      await new Promise<void>((resolve) => (nextBatch = resolve));
    return expects(rating, line);
  });
  const longer = profileOf(
    ...FIRST.slice(2).flatMap((san) =>
      ['h3', 'h4', 'Nh3', 'g4', 'b4'].map((second) =>
        game('black', san, 'b5', second, 'Bb7', 'Na3', 'a6'),
      ),
    ),
  );
  await load(longer);
  const at: Record<number, ReturnType<typeof useGuesses>> = {};
  for (const read of [25, 50, 75, 100, 110]) {
    nextBatch();
    await settled();
    expect(Object.keys(kept()!.readings)).toHaveLength(read);
    at[read] = listed.at(-1);
  }
  mockExpects.mockImplementation(expects);
  expect([at[25], at[50]]).toEqual([undefined, undefined]);
  expect(at[75]!.guesses).not.toEqual([]);
  expect(at[100]).toEqual(at[75]);
  expect(at[110]).not.toEqual(at[75]);
  // The last is what a list that starts now shows.
  const last = at[110];
  await act(async () => root.unmount());
  root = createRoot(document.createElement('div'));
  await load(longer);
  expect(listed.at(-1)).toEqual(last);
});

it('starts the guesses of a list anew once the games they rest on change', async () => {
  asked = { line: uciLine('Nf3'), wanted: true };
  // All at one time: when they were played tells nothing of which they are.
  const answered = (san: string) => game('black', san, 'b5');
  const played = () => listed.at(-1)!.guesses.find(({ uci }) => uci === 'b7b5')!.played;
  await load(profileOf(answered('a4'), answered('a3')));
  expect(played()).toBeCloseTo(2, 5);
  // A newer game, whose position Maia is still to read, takes the place of the one after 1.a3.
  const expects = mockExpects.getMockImplementation()!;
  let read = () => {};
  mockExpects.mockImplementationOnce(async (...position) => {
    await new Promise<void>((resolve) => (read = resolve));
    return expects(...position);
  });
  await load(profileOf(answered('c4'), answered('a4')));
  expect(played()).toBeCloseTo(1, 5);
  read();
  await settled();
  expect(played()).toBeCloseTo(2, 5);
});

it('gives a list no guesses where Maia fails', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await load(NED);
  asked = { line: uciLine('Nf3'), wanted: true };
  mockExpects.mockRejectedValueOnce(new Error('no network'));
  await load(NED);
  expect(mockExpects).toHaveBeenLastCalledWith(1500, asked.line);
  expect(listed.at(-1)).toBeUndefined();
});

it.each([
  ['unless wanted', { line: uciLine('Nf3'), wanted: false }],
  ['where nothing is like it', { line: [], wanted: true }],
  ['late in a game', { line: Array<string>(33).fill('g1f3'), wanted: true }],
])('gives a list no guesses %s', async (_case, at) => {
  asked = at;
  await load(NED);
  expect(listed.at(-1)).toBeUndefined();
});

it('says when Maia fails, keeping what it read before', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockExpects.mockImplementationOnce(mockExpects.getMockImplementation()!);
  mockExpects.mockRejectedValueOnce(new Error('no network'));
  await load(NED);
  expect(failures.at(-1)?.message).toBe('no network');
  expect(Object.keys(kept()!.readings)).toHaveLength(1);
});

it('keeps nothing of a person removed while Maia reads', async () => {
  const read = mockExpects.getMockImplementation()!;
  mockExpects.mockImplementationOnce(async (...asked) => {
    localStorage.clear();
    return read(...asked);
  });
  await load(NED);
  expect(mockExpects).toHaveBeenCalledTimes(1);
  expect(kept()).toBeUndefined();
});

it("keeps what was read before their games made room for another person's", async () => {
  const read = mockExpects.getMockImplementation()!;
  for (let i = 0; i < 25; i++) mockExpects.mockImplementationOnce(read);
  // During the second batch.
  mockExpects.mockImplementationOnce(async (...asked) => {
    localStorage.setItem(profileStorageKey(NED), profileText(profileOf()));
    return read(...asked);
  });
  await load(NED);
  expect(mockExpects).toHaveBeenCalledTimes(50);
  expect(Object.keys(kept()!.readings)).toHaveLength(25);
  // Until their games are back, nothing is asked of Maia for a guess.
  expect(await guess(profileOf(), 'Nf3')).toEqual([]);
  expect(mockExpects).toHaveBeenCalledTimes(50);
});

it('keeps only what is in the games of a person removed and added again while Maia reads', async () => {
  const again = profileOf(NED.games[0]);
  const read = mockExpects.getMockImplementation()!;
  for (let i = 0; i < 25; i++) mockExpects.mockImplementationOnce(read);
  // During the second batch.
  mockExpects.mockImplementationOnce(async (...asked) => {
    localStorage.clear();
    localStorage.setItem(profileStorageKey(NED), profileText(again));
    return read(...asked);
  });
  await load(NED);
  expect(mockExpects).toHaveBeenCalledTimes(50);
  // That game's positions were all in the first batch, whose readings went with the person.
  expect(kept()!.readings).toEqual({});
  await act(async () => root.unmount());
  root = createRoot(document.createElement('div'));
  await load(again);
  expect(Object.keys(kept()!.readings)).toHaveLength(again.games[0].movedIn.length);
});
