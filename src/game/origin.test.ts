import { describe, expect, it } from '@jest/globals';

import { gameLink } from './origin';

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
