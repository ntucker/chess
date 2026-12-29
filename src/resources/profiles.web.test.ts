import { afterEach, describe, expect, it } from '@jest/globals';

import { readStorage, storageKey, writeStorage } from '@/context/storage';
import { newProfile, profileText } from '@/profile/profile';

// Gives up a person's games when storage is full.
import './profiles';

afterEach(() => localStorage.clear());

/** A person last played at `checked`, whose games take about a third of the 5 million characters there are. */
const person = (name: string, checked: number) => {
  const profile = { ...newProfile({ site: 'lichess', name }), checked };
  return [
    storageKey(`profile/lichess/${name}`),
    profileText({
      ...profile,
      games: [{ at: 1, side: 'white', moves: [], movedIn: [], opening: 'x'.repeat(1_700_000) }],
    }),
  ] as const;
};

/** Who has their games on the device. */
const kept = () =>
  Object.keys(localStorage)
    .filter((key) => key.includes('profile/'))
    .map((key) => key.split('/').at(-1))
    .sort();

describe('when storage is full', () => {
  it('gives up the games of whoever was played longest ago', () => {
    writeStorage(...person('anna', 3));
    writeStorage(...person('erik', 1));
    // Loading still: nothing says when they were played.
    writeStorage(...person('new', 0));
    expect(kept()).toEqual(['anna', 'new']);
    writeStorage(...person('new', 4));
    writeStorage(...person('zoe', 5));
    expect(kept()).toEqual(['new', 'zoe']);
  });

  it('saves anything else in their place, but for the last person played', () => {
    writeStorage(...person('anna', 1));
    writeStorage(...person('erik', 2));
    writeStorage('settings', 's'.repeat(2_000_000));
    expect(localStorage.getItem('settings')).toHaveLength(2_000_000);
    expect(kept()).toEqual(['erik']);
    writeStorage('progress', 'p'.repeat(3_000_000));
    expect(localStorage.getItem('progress')).toBeNull();
    expect(readStorage('progress')).toHaveLength(3_000_000);
    expect(kept()).toEqual(['erik']);
  });
});
