import { describe, expect, it } from '@jest/globals';

import { gameLink, sideScore } from './origin';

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

describe('sideScore', () => {
  it('scores the game for the side the review takes', () => {
    expect(sideScore('1-0', 'white')).toBe('1');
    expect(sideScore('1-0', 'black')).toBe('0');
    expect(sideScore('0-1', 'black')).toBe('1');
    expect(sideScore('1/2-1/2', 'white')).toBe('½');
    expect(sideScore(undefined, 'white')).toBeUndefined();
  });
});
