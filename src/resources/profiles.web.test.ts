import { afterEach, describe, expect, it } from '@jest/globals';

import { storageKey, storedKeys } from '@/context/storage';
import { GAMES_STEP, newProfile, parseProfile, profileText } from '@/profile/profile';

import { getProfile, ProfilesSync, ROOM_FOR_GAMES, wantMoreGames } from './profiles';

afterEach(() => localStorage.clear());

const PEOPLE = storageKey('games/');
const lichess = (name: string) => ({ site: 'lichess', name }) as const;

/** Keeps a person last played at `checked`, whose `count` games take about `share` of the room there is for games. */
const keep = (name: string, checked: number, share: number, count = 1) => {
  const opening = 'x'.repeat((ROOM_FOR_GAMES * share) / count);
  const game = {
    site: 'lichess',
    speed: 'blitz',
    side: 'white',
    moves: ['e2e4'],
    later: [],
    movedIn: ['start'],
    opening,
  } as const;
  localStorage.setItem(
    `${PEOPLE}lichess/${name}`,
    profileText({
      ...newProfile(lichess(name)),
      checked,
      games: Array.from({ length: count }, (_, at) => ({ ...game, at })),
    }),
  );
};

/** Who has their games on the device. */
const kept = () =>
  storedKeys(PEOPLE)
    .filter((key) => parseProfile(localStorage.getItem(key) ?? '')?.games.length)
    .map((key) => key.split('/').at(-1))
    .sort();

it('asks for the games again when another tab took them off the device', async () => {
  // This tab still shows them, with its button for older ones.
  expect(await wantMoreGames(lichess('ned'))).toEqual([
    { ...newProfile(lichess('ned')), wanted: 2 * GAMES_STEP },
  ]);
  expect(await getProfile(lichess('ned'))).toMatchObject({ wanted: 2 * GAMES_STEP });
});

describe('games an earlier version kept only the openings of', () => {
  const before = `${storageKey('profile/')}lichess/ned`;
  const saveBefore = (count: number) =>
    localStorage.setItem(
      before,
      JSON.stringify({ ...lichess('Ned'), version: 3, wanted: 500, games: Array(count).fill({}) }),
    );

  it('load again whole, as many as there were', async () => {
    saveBefore(1200);
    new ProfilesSync();
    expect(localStorage.getItem(before)).toBeNull();
    expect(await getProfile(lichess('Ned'))).toEqual({
      ...newProfile(lichess('Ned')),
      wanted: 1200,
    });
  });

  it('leave the whole ones alone when a tab of that version saves them again', async () => {
    keep('ned', 5, 0.1, 3);
    const whole = await getProfile(lichess('ned'));
    expect(whole).toMatchObject({ checked: 5, games: { length: 3 } });
    saveBefore(1);
    expect(await getProfile(lichess('ned'))).toEqual(whole);
    new ProfilesSync();
    expect(await getProfile(lichess('ned'))).toEqual(whole);
    expect(localStorage.getItem(before)).toBeNull();
  });
});

describe("the room for people's games", () => {
  it('keeps everyone who fits', async () => {
    keep('anna', 2, 0.4);
    keep('erik', 1, 0.4);
    await getProfile(lichess('new'));
    expect(kept()).toEqual(['anna', 'erik']);
  });

  it('is made by whoever was played longest ago, never the person being saved', async () => {
    keep('anna', 3, 0.4);
    keep('erik', 2, 0.4);
    keep('zoe', 1, 0.4);
    await getProfile(lichess('new'));
    expect(kept()).toEqual(['anna', 'erik']);

    keep('zoe', 1, 0.4);
    await wantMoreGames(lichess('zoe'));
    expect(kept()).toEqual(['anna', 'zoe']);
  });

  it('leaves whoever made it able to load as many games again, and more', async () => {
    keep('anna', 2, 0.6);
    // More than were wanted, as a month of games brings.
    keep('erik', 1, 0.6, GAMES_STEP + 100);
    await getProfile(lichess('new'));
    expect(kept()).toEqual(['anna']);
    expect(await wantMoreGames(lichess('erik'))).toEqual([
      { ...newProfile(lichess('erik')), wanted: 2 * GAMES_STEP + 100 },
    ]);
  });

  it('is made by a save that no longer reads before anyone', async () => {
    keep('anna', 1, 0.6);
    localStorage.setItem(`${PEOPLE}lichess/old`, 'x'.repeat(ROOM_FOR_GAMES * 0.5));
    await getProfile(lichess('new'));
    expect(kept()).toEqual(['anna']);
  });

  it('is made by the save of an earlier version before anyone, which wants as many games again', async () => {
    keep('anna', 1, 0.6);
    keep('old', 2, 0.5);
    const key = `${PEOPLE}lichess/old`;
    const before = { ...JSON.parse(localStorage.getItem(key)!), version: 2, wanted: 1500 };
    localStorage.setItem(key, JSON.stringify(before));
    await getProfile(lichess('new'));
    expect(kept()).toEqual(['anna']);
    expect(localStorage.getItem(key)!.length).toBeLessThan(1000);
    expect(parseProfile(localStorage.getItem(key)!)!.wanted).toBe(1500);
  });
});
