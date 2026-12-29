import { afterEach, describe, expect, it } from '@jest/globals';

import { storageKey, storedKeys } from '@/context/storage';
import { newProfile, profileText } from '@/profile/profile';

import { getProfile, ROOM_FOR_GAMES, wantMoreGames } from './profiles';

afterEach(() => localStorage.clear());

const PEOPLE = storageKey('profile/');
const lichess = (name: string) => ({ site: 'lichess', name }) as const;

/** Keeps a person last played at `checked`, whose games take about `share` of the room there is for games. */
const keep = (name: string, checked: number, share: number) => {
  const opening = 'x'.repeat(ROOM_FOR_GAMES * share);
  localStorage.setItem(
    `${PEOPLE}lichess/${name}`,
    profileText({
      ...newProfile(lichess(name)),
      checked,
      games: [{ at: 1, side: 'white', moves: ['e2e4'], movedIn: ['start'], opening }],
    }),
  );
};

/** Who has their games on the device. */
const kept = () =>
  storedKeys(PEOPLE)
    .map((key) => key.split('/').at(-1))
    .sort();

describe("the room for people's games", () => {
  it('keeps everyone who fits', async () => {
    keep('anna', 2, 0.4);
    keep('erik', 1, 0.4);
    await getProfile(lichess('new'));
    expect(kept()).toEqual(['anna', 'erik', 'new']);
  });

  it('is made by whoever was played longest ago, never the person being saved', async () => {
    keep('anna', 3, 0.4);
    keep('erik', 2, 0.4);
    keep('zoe', 1, 0.4);
    await getProfile(lichess('new'));
    expect(kept()).toEqual(['anna', 'erik', 'new']);

    keep('zoe', 1, 0.4);
    await wantMoreGames(lichess('zoe'));
    expect(kept()).toEqual(['anna', 'new', 'zoe']);
  });

  it('is made by a save that no longer reads before anyone', async () => {
    keep('anna', 1, 0.6);
    localStorage.setItem(`${PEOPLE}lichess/old`, 'x'.repeat(ROOM_FOR_GAMES * 0.5));
    await getProfile(lichess('new'));
    expect(kept()).toEqual(['anna', 'new']);
  });
});
