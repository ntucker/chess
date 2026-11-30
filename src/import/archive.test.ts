import { describe, expect, it } from '@jest/globals';

import { findInMonth, searchMonths } from './archive';

/** A game's PGN, whose page is chess.com's `type` game `id`. */
const game = (type: string, id: number) =>
  `[Event "Live Chess"]\n[Link "https://www.chess.com/game/${type}/${id}"]\n\n1. e4 *`;

describe('searchMonths', () => {
  it('reads the last 12 months of an archive, newest first', () => {
    const archive = Array.from({ length: 14 }, (_, month) => `m${month}`);
    expect(searchMonths(archive)).toEqual(archive.slice(2).reverse());
  });
});

describe('findInMonth', () => {
  const link = { id: '20', type: 'live' } as const;

  it('finds the game its link names', () => {
    const found = game('live', 20);
    expect(findInMonth([game('live', 21), found], link)).toBe(found);
    // A game with no page is passed over.
    expect(findInMonth(['1. e4 *', found], link)).toBe(found);
  });

  it('passes a live game once every live game that month came before it', () => {
    expect(findInMonth([game('live', 19), game('live', 18), game('daily', 99)], link)).toBe(
      'passed',
    );
  });

  it('never passes a daily game, which can end months after it starts', () => {
    expect(findInMonth([game('daily', 19)], { id: '20', type: 'daily' })).toBeUndefined();
  });

  it('looks on while the month holds later games, or none of its kind', () => {
    expect(findInMonth([game('live', 21), game('live', 19)], link)).toBeUndefined();
    expect(findInMonth([game('daily', 5)], link)).toBeUndefined();
    expect(findInMonth([], link)).toBeUndefined();
  });
});
