import { DataProvider, getDefaultManagers, useController } from '@data-client/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { Color } from '@/game/replay';
import { uciLine } from '@/lesson/lesson.fixture';
import { parseHabits } from '@/profile/habits';
import type { PersonGames } from '@/profile/person';
import {
  newProfile,
  type ProfileGame,
  type ProfileGames,
  profileStorageKey,
  profileText,
} from '@/profile/profile';
import { game, profileOf } from '@/profile/profile.fixture';

import { forgetHabits, habitGuesses, useGuesses, useHabitsLoading } from './habits';
import { ProfilesSync } from './profiles';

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

function Loader({ profile }: { readonly profile: PersonGames }) {
  controllers.push(useController());
  listed.push(useGuesses(profile, asked.line, asked.wanted));
  failures.push(useHabitsLoading(profile).error);
  return null;
}

/** Shows `profile`'s loading until nothing more of it changes. */
async function load(profile: ProfileGames) {
  localStorage.setItem(profileStorageKey(profile), profileText(profile));
  await show(profile);
}

const managers = () => [new ProfilesSync(), ...getDefaultManagers()];

async function show(profile: PersonGames) {
  await act(async () =>
    root.render(
      <DataProvider managers={managers}>
        <Loader profile={profile} />
      </DataProvider>,
    ),
  );
  await settled();
}

/** Starts the next visit, whose store is empty. */
async function reopen() {
  await act(async () => root.unmount());
  root = createRoot(document.createElement('div'));
}

/** Lets the store take in what is answered. */
const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

/** What `person` would play after `sans`. */
async function guess(person: PersonGames, ...sans: string[]) {
  const guesses = habitGuesses(controllers.at(-1)!, person)(uciLine(...sans));
  await settled();
  return guesses;
}

const kept = (account = 'lichess/ned') =>
  parseHabits(localStorage.getItem(`remakeable/habits/${account}`) ?? '');

beforeEach(() => {
  localStorage.clear();
  mockExpects.mockClear();
  controllers.length = 0;
  failures.length = 0;
  listed.length = 0;
  asked = { line: [], wanted: false };
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
});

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
  await reopen();
  await load(NED);
  expect(mockExpects).toHaveBeenCalledTimes(72);
});

describe('of a person with two accounts', () => {
  const OTHER_ID = { site: 'chess.com', name: 'ned_k' } as const;
  /** Rated as NED is, by what chess.com counts lower: after 1.g4, and after 1.a3, which NED met too. */
  const OTHER = {
    ...newProfile(OTHER_ID),
    games: [game('black', 'g4', 'b5'), game('black', 'a3', 'b5')].map((played) => ({
      ...played,
      site: OTHER_ID.site,
      rating: 1350,
    })),
  };
  const NED_RATED = { ...NED, games: NED.games.map((played) => ({ ...played, rating: 1500 })) };
  const JOINED = { ...NED_RATED, also: [OTHER_ID], games: [...OTHER.games, ...NED_RATED.games] };
  const readings = (account: string) => Object.keys(kept(account)?.readings ?? {}).length;
  beforeEach(() => {
    for (const account of [NED_RATED, OTHER]) {
      localStorage.setItem(profileStorageKey(account), profileText(account));
    }
  });

  // Also what this visit alone kept, which no cleared storage takes along.
  afterEach(() => [NED_RATED, OTHER].forEach(forgetHabits));

  it('keeps what it reads with the account whose games it is from', async () => {
    await show(JOINED);
    expect(mockExpects).toHaveBeenCalledTimes(73);
    expect([readings('lichess/ned'), readings('chess.com/ned_k')]).toEqual([72, 2]);
    expect((await guess(JOINED, 'Nf3'))[0].uci).toBe('b7b5');
    // Split, neither has anything of the other's, nor anything to read again.
    mockExpects.mockClear();
    await show(OTHER);
    expect(mockExpects).not.toHaveBeenCalled();
  });

  it('reads no position again where the device has room for one account only', async () => {
    await show(JOINED);
    const room = localStorage.getItem('remakeable/habits/lichess/ned')!.length;
    localStorage.removeItem('remakeable/habits/lichess/ned');
    localStorage.removeItem('remakeable/habits/chess.com/ned_k');
    await reopen();
    mockExpects.mockClear();
    const { setItem } = Storage.prototype;
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      text: string,
    ) {
      const others = Object.keys(this).filter((at) => at !== key && at.startsWith('remakeable/'));
      const taken = others.reduce((sum, at) => sum + this.getItem(at)!.length, text.length);
      if (key.startsWith('remakeable/') && taken > room) throw new Error('QuotaExceededError');
      setItem.call(this, key, text);
    });
    // Each batch takes longer than the store keeps its answer.
    const { now } = Date;
    jest.spyOn(Date, 'now').mockImplementation(() => now() + mockExpects.mock.calls.length * 100);
    await show(JOINED);
    expect(mockExpects).toHaveBeenCalledTimes(73);
    expect((await guess(JOINED, 'Nf3'))[0].uci).toBe('b7b5');
  });

  it('reads on at the level of the games there are, where an account has none left', async () => {
    await show(OTHER);
    await reopen();
    // That account's games made room for another person's, and the player is stronger in the other's.
    localStorage.setItem(profileStorageKey(OTHER), profileText({ ...OTHER, games: [] }));
    const games = NED.games.map((played) => ({ ...played, rating: 1800 }));
    localStorage.setItem(profileStorageKey(NED), profileText({ ...NED, games }));
    mockExpects.mockClear();
    await show({ ...OTHER, also: [{ site: NED.site, name: NED.name }], games });
    expect(mockExpects).toHaveBeenCalledTimes(72);
  });

  it('keeps nothing of an account split off and removed while Maia reads', async () => {
    const read = mockExpects.getMockImplementation()!;
    mockExpects.mockImplementationOnce(async (...asked) => {
      localStorage.removeItem(profileStorageKey(OTHER));
      return read(...asked);
    });
    await show(JOINED);
    expect(Object.keys(kept()!.readings)).not.toContain(OTHER.games[0].movedIn[0]);
    expect(kept('chess.com/ned_k')).toBeUndefined();
  });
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
  const once = FIRST.slice(2).flatMap((san) =>
    ['h3', 'h4', 'Nh3', 'g4', 'b4'].map((second) =>
      game('black', san, 'b5', second, 'Bb7', 'Na3', 'a6'),
    ),
  );
  const older = Array<ProfileGame>(50).fill(game('black', 'c3', 'e5'));
  const withOlder = profileOf(
    ...[...once, ...once, ...once, ...once, ...older].map((played, i) => ({ ...played, at: -i })),
  );
  // As many as are read.
  const longer = { ...withOlder, games: withOlder.games.slice(0, 200) };
  await load(longer);
  const at: Record<number, ReturnType<typeof useGuesses>> = {};
  for (const read of [25, 50, 75, 100, 110]) {
    nextBatch();
    await settled();
    // A page of games too old to be read brings those that are in a new list.
    if (read === 100) await load(withOlder);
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
  await load(withOlder);
  expect(listed.at(-1)).toEqual(last);
});

it('starts the guesses of a list anew once the games they rest on change', async () => {
  asked = { line: uciLine('Nf3'), wanted: true };
  // All at one time: when they were played tells nothing of which they are.
  const answered = (san: string) => ({ ...game('black', san, 'b5'), from: san });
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

it('gives a list nothing of the player before, whose games were against this one', async () => {
  asked = { line: uciLine('Nf3'), wanted: true };
  const expects = mockExpects.getMockImplementation()!;
  let read = () => {};
  const held = new Promise<void>((resolve) => (read = resolve));
  mockExpects.mockImplementation(async (rating, line) => {
    if (line.join() === uciLine('c4', 'b5').join()) await held;
    return expects(rating, line);
  });
  const games = (side: Color, ...sans: string[]) =>
    sans.map((san) => ({ ...game(side, san, 'b5', 'h3'), from: san }));
  const ned = profileOf(...games('black', 'c4', 'a4', 'a3'));
  await load(ned);
  const other = newProfile({ site: 'lichess', name: 'Other' });
  await load({ ...other, games: games('white', 'a4', 'a3') });
  // Three of their four positions are read.
  const partlyRead = { ...other, games: games('white', 'c4', 'a4', 'a3') };
  await load(partlyRead);
  await load(ned);
  expect(listed.at(-1)!.guesses[0].uci).toBe('b7b5');
  await load(partlyRead);
  expect(listed.at(-1)).toBeUndefined();
  read();
  await settled();
  mockExpects.mockImplementation(expects);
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

it.each([
  ['later', false],
  ['before this one hears of it', true],
])('reads a person anew whom another tab removed and added again %s', async (_, before) => {
  // Only this visit keeps what is read.
  const { setItem } = Storage.prototype;
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key: string,
    text: string,
  ) {
    if (key.startsWith('remakeable/')) throw new Error('QuotaExceededError');
    setItem.call(this, key, text);
  });
  const rated = (rating: number) =>
    profileOf(...NED.games.slice(0, 1).map((played) => ({ ...played, rating })));
  await load(rated(1500));
  expect(mockExpects.mock.calls.map(([rating]) => rating)).toEqual([1500, 1500]);

  mockExpects.mockClear();
  // A step stronger, which would leave readings from before at their level.
  const again = rated(1600);
  localStorage.removeItem(profileStorageKey(NED));
  if (before) localStorage.setItem(profileStorageKey(NED), profileText(again));
  const event = new StorageEvent('storage', { key: profileStorageKey(NED), newValue: null });
  await act(async () => window.dispatchEvent(event));
  await load(again);
  expect(mockExpects.mock.calls.map(([rating]) => rating)).toEqual([1600, 1600]);
  forgetHabits(NED);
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
  await reopen();
  await load(again);
  expect(Object.keys(kept()!.readings)).toHaveLength(again.games[0].movedIn.length);
});
