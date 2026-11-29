import { describe, expect, it } from '@jest/globals';

import type { Evaluation, FinalAnalysis } from '@/evaluation/evaluation';

import { allowance, patriciaReply } from './reply';

/** A final analysis of `lines`, each a move and White's advantage in pawns (or a mate). */
const analysis = (lines: readonly [string, Evaluation][]): FinalAnalysis => ({
  lines: lines.map(([uci, evaluation]) => ({ uci, evaluation })),
  depth: 12,
  final: true,
});
const pawns = (amount: number): Evaluation => ({ score: 0.5, pawns: amount });
const mate = (moves: number): Evaluation => ({ score: moves > 0 ? 1 : 0, pawns: 0, mate: moves });

// Patricia's five best after 1.e4 e5 2.Nf3 Nc6 (White to move), from a real search.
const italian = analysis([
  ['d2d4', pawns(0.67)],
  ['f1e2', pawns(0.44)],
  ['b1c3', pawns(0.35)],
  ['f1c4', pawns(0.32)],
  ['f1b5', pawns(0.28)],
]);

describe('patriciaReply', () => {
  it('gives away more the lower its rating', () => {
    expect(allowance(2300)).toBeCloseTo(0.28);
    expect(allowance(2700)).toBeCloseTo(0.12);
    expect(allowance(3500)).toBe(0);
  });

  it('plays the lowest-ranked move within its allowance', () => {
    // 2300 may give away 0.28: Be2 (0.23) is the last within it.
    expect(patriciaReply(italian, 'white', 2300)).toBe('f1e2');
    // 2700 may give away 0.12: only d4.
    expect(patriciaReply(italian, 'white', 2700)).toBe('d2d4');
  });

  it("measures the loss from Black's side when Black moves", () => {
    const black = analysis([
      ['g8f6', pawns(-0.2)],
      ['f8c5', pawns(-0.1)],
      ['d7d6', pawns(0.3)],
    ]);
    expect(patriciaReply(black, 'black', 2300)).toBe('f8c5');
  });

  it('plays a mate rather than a move that only wins', () => {
    const mating = analysis([
      ['d1h5', mate(2)],
      ['f1c4', mate(4)],
      ['b1c3', pawns(9)],
    ]);
    expect(patriciaReply(mating, 'white', 2300)).toBe('d1h5');
  });

  it('fails on an analysis with no move', () => {
    const over = { lines: [{ evaluation: mate(0) }], depth: 0, final: true } as const;
    expect(() => patriciaReply(over, 'white', 2300)).toThrow('Patricia found no move');
  });
});
