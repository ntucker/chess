import { describe, expect, it } from '@jest/globals';

import { gameLink, sideOf } from './origin';

describe('gameLink', () => {
  it('links only to a game page on lichess or chess.com, over https', () => {
    expect(gameLink('https://lichess.org/q7ZvsdUF')?.site).toBe('lichess');
    expect(gameLink('https://chess.com/game/live/1')?.site).toBe('chess.com');
    expect(gameLink('http://lichess.org/q7ZvsdUF')).toBeUndefined();
    expect(gameLink('https://lichess.org.evil.com/x')).toBeUndefined();
    expect(gameLink('javascript:alert(1)')).toBeUndefined();
    expect(gameLink('https://lichess.org/')).toBeUndefined();
  });
});

describe('sideOf', () => {
  it('is the side a player played, in any case, else White', () => {
    const players = { white: 'ZARASDRTA', black: 'erik' };
    expect(sideOf(players, 'Erik')).toBe('black');
    expect(sideOf(players, 'zarasdrta')).toBe('white');
    expect(sideOf(players, 'someone')).toBe('white');
    expect(sideOf(players)).toBe('white');
    // The first name that played wins: the learner's names on each site, say.
    expect(sideOf(players, undefined, 'someone', 'ERIK', 'zarasdrta')).toBe('black');
  });
});
