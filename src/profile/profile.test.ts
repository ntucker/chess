import { describe, expect, it } from '@jest/globals';

import { movesText } from './moveText';
import { levelFor, newProfile, parseProfile, playerOf, profileKey, profileText } from './profile';

const PERSON = {
  ...newProfile({ site: 'lichess', name: 'Erik' }),
  games: [
    {
      at: 1700000000,
      site: 'lichess',
      speed: 'blitz',
      side: 'black',
      moves: ['e2e4', 'c7c5'],
      later: ['g1f3', 'a7a8n', 'h7g8q'],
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

  const erik = { version: 4, site: 'lichess', name: 'Erik' };
  const read = (saved: unknown) => parseProfile(JSON.stringify(saved));

  it('loses only what is damaged: a game, or everything in a text that is not theirs', () => {
    const games = [
      {
        at: 'today',
        speed: 'blitz',
        side: 'black',
        moves: movesText(['e2e4', 'e7e5']),
        later: '',
        movedIn: 'abc',
      },
      {
        at: 1,
        speed: 'brisk',
        side: 'black',
        moves: movesText(['e2e4', 'e7e5']),
        later: '',
        movedIn: 'abc',
      },
      // A position missing for one of Black's two moves.
      {
        at: 1,
        speed: 'blitz',
        side: 'black',
        moves: movesText(['e2e4', 'e7e5', 'g1f3', 'b8c6']),
        later: '',
        movedIn: 'abc',
      },
      { at: 1, speed: 'blitz', side: 'black', moves: 'e2e4', later: '', movedIn: 'abc' },
      // Only its later moves are damaged.
      {
        at: 1,
        speed: 'blitz',
        side: 'black',
        moves: movesText(['e2e4', 'e7e5']),
        later: 'g1f3',
        movedIn: 'abc',
      },
    ];
    expect(read({ ...erik, games })).toEqual(newProfile({ site: 'lichess', name: 'Erik' }));
    expect(read({ ...erik, games, site: 'playchess' })).toBeUndefined();
    expect(parseProfile('')).toBeUndefined();
  });

  it('loads as many games again when an earlier version of the app saved them', () => {
    const before = { ...JSON.parse(profileText(PERSON)), version: 3 };
    const again = newProfile({ site: 'lichess', name: 'Erik' });
    expect(read(before)).toEqual({ ...again, wanted: 1000 });
    expect(read({ ...before, wanted: 9000 })).toEqual({ ...again, wanted: 2000 });
    expect(read({ ...before, wanted: 'all' })).toEqual(again);
    // Newer games come on top of those wanted.
    const more = Array.from({ length: 1200 }, () => ({}));
    expect(read({ ...before, games: more })).toEqual({ ...again, wanted: 1200 });
  });

  it('is one person however the name is typed, and another on the other site', () => {
    expect(profileKey({ site: 'lichess', name: 'ERIK' })).toBe(profileKey(PERSON));
    expect(profileKey({ site: 'chess.com', name: 'Erik' })).not.toBe(profileKey(PERSON));
  });
});

describe('playerOf', () => {
  const game = {
    from: 'https://lichess.org/q7ZvsdUF',
    players: { white: 'Anonymous', black: 'Erik' },
    ratings: { black: 1437 },
  } as const;

  it("is the player of a side, by their name and rating on the game's site", () => {
    expect(playerOf(game, 'black')).toEqual({
      id: { site: 'lichess', name: 'Erik' },
      rating: 1437,
    });
  });

  it('is nobody without a site to load their games from, or a name an account can have', () => {
    expect(playerOf({ ...game, from: undefined }, 'black')).toBeUndefined();
    expect(playerOf(game, 'white')).toBeUndefined();
    expect(playerOf({ ...game, players: { white: 'anonymous' } }, 'white')).toBeUndefined();
    const machine = { ...game, players: { black: 'lichess AI level 3' } };
    expect(playerOf(machine, 'black')).toBeUndefined();
    expect(playerOf(machine, 'white')).toBeUndefined();
  });

  it("is nobody for chess.com's computer players, named like anyone", () => {
    const on = (page: string) =>
      playerOf({ players: { black: 'Sven-BOT' }, from: `https://www.chess.com/${page}` }, 'black');
    expect(on('game/live/186299800014')?.id).toEqual({ site: 'chess.com', name: 'Sven-BOT' });
    expect(on('game/daily/1067252730')).toBeDefined();
    expect(on('game/computer/1234567')).toBeUndefined();
    expect(on('analysis/game/computer/1234567')).toBeUndefined();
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
