import { describe, expect, it } from '@jest/globals';

import { levelFor, newProfile, parseProfiles, profileKey, profilesText } from './profile';

const PERSON = {
  ...newProfile({ site: 'lichess', name: 'Erik' }),
  games: [
    {
      at: 1700000000,
      side: 'black',
      moves: ['e2e4', 'c7c5'],
      movedIn: ['abc'],
      rating: 1437,
      result: '0-1',
      from: 'https://lichess.org/q7ZvsdUF',
    },
  ],
  loaded: { from: 1700000000, to: 1700000000 },
  complete: true,
  wanted: 1000,
  checked: 1700000001000,
  level: 1900,
} as const;

describe('the people kept on the device', () => {
  it('read back as they were saved', () => {
    expect(parseProfiles(profilesText([PERSON]))).toEqual([PERSON]);
  });

  it('lose only what is damaged: a game, a person, or everything in a text that is not theirs', () => {
    const text = JSON.stringify({
      version: 1,
      profiles: [
        { site: 'lichess', name: 'Erik', games: [{ at: 'today', side: 'black', moves: 'e2e4' }] },
        { site: 'playchess', name: 'Anna', games: [] },
        // A position missing for one of Black's two moves.
        {
          ...{ site: 'chess.com', name: 'Eve' },
          games: [{ at: 1, side: 'black', moves: 'e2e4 e7e5 g1f3 b8c6', movedIn: 'abc' }],
        },
        'Ned',
      ],
    });
    expect(parseProfiles(text)).toEqual([
      newProfile({ site: 'lichess', name: 'Erik' }),
      newProfile({ site: 'chess.com', name: 'Eve' }),
    ]);
    expect(parseProfiles('')).toEqual([]);
    expect(parseProfiles('{"version":2,"profiles":[]}')).toEqual([]);
  });

  it('are one person however the name is typed, and another on the other site', () => {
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
