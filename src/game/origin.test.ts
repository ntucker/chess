import { describe, expect, it } from '@jest/globals';

import { gameLink, sideMood } from './origin';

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

describe('sideMood', () => {
  it('scores the game for the side the review takes', () => {
    expect(sideMood('1-0', 'white')).toBe('won');
    expect(sideMood('1-0', 'black')).toBe('lost');
    expect(sideMood('0-1', 'black')).toBe('won');
    expect(sideMood('1/2-1/2', 'white')).toBe('drawn');
  });
});
