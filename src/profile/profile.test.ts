import { describe, expect, it } from '@jest/globals';

import { levelFor, newProfile, parseProfile, profileKey, profileText } from './profile';

const PERSON = {
  ...newProfile({ site: 'lichess', name: 'Erik' }),
  games: [
    {
      at: 1700000000,
      side: 'black',
      moves: ['e2e4', 'c7c5'],
      movedIn: ['abc'],
      rating: 1437,
      against: 1502,
      result: '0-1',
      opening: 'Sicilian Defense',
      from: 'https://lichess.org/q7ZvsdUF',
    },
  ],
  loaded: { from: 1700000000, to: 1700000000 },
  complete: true,
  wanted: 1000,
  checked: 1700000001000,
} as const;

describe('a person kept on the device', () => {
  it('reads back as they were saved', () => {
    expect(parseProfile(profileText(PERSON))).toEqual(PERSON);
  });

  it('loses only what is damaged: a game, or everything in a text that is not theirs', () => {
    const erik = { version: 1, site: 'lichess', name: 'Erik' };
    const read = (saved: unknown) => parseProfile(JSON.stringify(saved));
    const games = [
      { at: 'today', side: 'black', moves: 'e2e4' },
      // A position missing for one of Black's two moves.
      { at: 1, side: 'black', moves: 'e2e4 e7e5 g1f3 b8c6', movedIn: 'abc' },
    ];
    expect(read({ ...erik, games })).toEqual(newProfile({ site: 'lichess', name: 'Erik' }));
    expect(read({ ...erik, games, version: 2 })).toBeUndefined();
    expect(read({ ...erik, games, site: 'playchess' })).toBeUndefined();
    expect(parseProfile('')).toBeUndefined();
  });

  it('is one person however the name is typed, and another on the other site', () => {
    expect(profileKey({ site: 'lichess', name: 'ERIK' })).toBe(profileKey(PERSON));
    expect(profileKey({ site: 'chess.com', name: 'Erik' })).not.toBe(profileKey(PERSON));
  });
});

describe('levelFor', () => {
  it('is the nearest step a person can be as strong as, never Stockfish', () => {
    expect(levelFor('lichess', 700)).toBe(1100);
    expect(levelFor('lichess', 1437)).toBe(1400);
    expect(levelFor('lichess', 2240)).toBe('patricia-2k');
    expect(levelFor('lichess', 3400)).toBe('patricia-full');
  });

  it("raises a chess.com rating to lichess's scale", () => {
    expect(levelFor('chess.com', 1437)).toBe(1600);
  });
});
