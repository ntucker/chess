import { describe, expect, it } from '@jest/globals';

import { sharedText } from './share';

describe('sharedText', () => {
  it("takes the box's own text, else the shared link, else a link inside the shared text", () => {
    expect(sharedText({ q: 'erik', url: 'https://lichess.org/a' })).toBe('erik');
    expect(sharedText({ url: 'https://lichess.org/q7ZvsdUF', text: 'My game' })).toBe(
      'https://lichess.org/q7ZvsdUF',
    );
    expect(
      sharedText({ text: 'Check out my game https://www.chess.com/game/live/186299800014 !' }),
    ).toBe('https://www.chess.com/game/live/186299800014');
  });

  it('takes shared text with no link whole, such as a PGN, and nothing from nothing', () => {
    expect(sharedText({ text: '1. e4 e5 2. Nf3' })).toBe('1. e4 e5 2. Nf3');
    expect(sharedText({ text: '' })).toBeUndefined();
    expect(sharedText({})).toBeUndefined();
  });
});
