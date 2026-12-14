import { afterEach, describe, expect, it, jest } from '@jest/globals';

import type { Uci } from '@/lesson/lesson';
import { lineKeys } from '@/lesson/select';

import { getBandShares } from './bandShares';
import * as explorer from './explorer';

const mockShares = jest.fn(async (_rating: number, _line: readonly string[]) => ({
  a7a6: 0.7,
  h7h6: 0.3,
}));
jest.mock('@/maia/engine', () => ({
  maiaShares: (rating: number, line: readonly string[]) => mockShares(rating, line),
}));

/** The Stafford Gambit after 4...dxc6 5.d3, Black to move. */
const LINE: readonly Uci[] = [
  'e2e4',
  'e7e5',
  'g1f3',
  'g8f6',
  'f3e5',
  'b8c6',
  'e5c6',
  'd7c6',
  'd2d3',
];
const KEY = lineKeys(LINE).at(-1)!;

const counted = (counts: Record<string, number>, total: number) =>
  jest
    .spyOn(explorer, 'askCounts')
    .mockImplementation(async (band, position) => ({ band, position, counts, total }));

afterEach(() => {
  jest.restoreAllMocks();
  mockShares.mockClear();
});

describe('getBandShares', () => {
  it("asks the explorer in the board's lane where the line leads", async () => {
    const ask = counted({ a7a6: 600 }, 1000);
    expect(await getBandShares(1400, LINE)).toEqual({
      counts: { band: 1400, position: KEY, counts: { a7a6: 600 }, total: 1000 },
    });
    expect(ask).toHaveBeenCalledWith(1400, KEY, 'board');
    expect(mockShares).not.toHaveBeenCalled();
  });

  it("adds Maia's estimate for the band where too few games reach the position", async () => {
    counted({ a7a6: 30 }, 40);
    // 40 games are too few to judge: the 1400–1599 band's network, Maia 1500, stands in.
    expect((await getBandShares(1400, LINE)).estimate).toEqual({
      rating: 1500,
      moves: LINE.join(' '),
      shares: { a7a6: 0.7, h7h6: 0.3 },
    });
    expect(mockShares).toHaveBeenCalledWith(1500, LINE);
  });
});
