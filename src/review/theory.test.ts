import { describe, expect, it } from '@jest/globals';

import { ADVANCE, keyAfter, SAMPLE, TRAP, uciLine, withMoves } from '@/lesson/lesson.fixture';
import { lineKeys } from '@/lesson/select';

import { gameTheory, guideMoves, learnerLeft } from './theory';

const theoryOf = (...sans: string[]) => {
  const moves = uciLine(...sans);
  return gameTheory(SAMPLE, moves, lineKeys(moves));
};

describe('gameTheory', () => {
  it('marks where a side leaves the guide, and the moves after it out', () => {
    // White's 5.h4 isn't among the guide's replies to 4...Bf5.
    const theory = theoryOf(...ADVANCE, 'Bf5', 'h4', 'h5');
    expect(theory?.steps).toEqual(['in', 'in', 'in', 'in', 'in', 'in', 'left', 'out']);
    expect(theory?.departure).toEqual({ kind: 'left', ply: 6 });
  });

  it("marks where the guide's line ends", () => {
    // The guide's line ends with 7...e6: the position after it has no entry.
    const theory = theoryOf(...TRAP, 'e6', 'Be2');
    expect(theory?.steps.slice(-2)).toEqual(['in', 'out']);
    expect(theory?.departure).toEqual({ kind: 'ended', ply: TRAP.length + 1 });
  });

  it('follows a game the guide covers to its last move', () => {
    expect(theoryOf(...ADVANCE, 'Bf5')?.departure).toEqual({ kind: 'followed' });
  });

  it('has nothing to compare with where the guide has no moves at the start', () => {
    const moves = uciLine('d4', 'd5');
    const keys = lineKeys(moves);
    const { [keys[0]]: _, ...positions } = SAMPLE.positions;
    expect(gameTheory({ ...SAMPLE, positions }, moves, keys)).toBeUndefined();
  });
});

describe('guideMoves', () => {
  it("lists the guide's moves in its order, with book labels and notes", () => {
    const moves = guideMoves(SAMPLE, keyAfter(...ADVANCE), undefined);
    expect(moves.map(({ san, label }) => [san, label])).toEqual([
      ['Bf5', 'book'],
      ['c5', 'book'],
    ]);
    expect(moves[0].note).toEqual(expect.any(String));
  });

  it("marks the mistakes the guide knows, on either side's moves", () => {
    const moves = guideMoves(SAMPLE, keyAfter(...TRAP), undefined);
    expect(moves.map(({ san, mistake }) => [san, mistake])).toEqual([
      ['e6', undefined],
      ['Nxe5', true],
    ]);
  });

  it('lists nothing where the guide has no moves', () => {
    expect(guideMoves(SAMPLE, keyAfter(...ADVANCE, 'Bf5', 'h4'), undefined)).toEqual([]);
  });
});

describe('guideMoves, listing a few', () => {
  const key = keyAfter('e4', 'c6');
  const many = withMoves(SAMPLE, key, (moves) => [
    ...moves,
    ...['c2c4', 'b1c3', 'g1f3', 'd2d3', 'f2f4', 'g2g3'].map((uci, n) => ({
      uci,
      games: [10 - n, 10 - n],
    })),
  ]);

  it('lists the most played in the band first, the first few of them, and the move played', () => {
    // The sample's 2.d4 has the most games.
    expect(guideMoves(many, key, 0).map(({ san }) => san)).toEqual([
      'd4',
      'c4',
      'Nc3',
      'Nf3',
      'd3',
    ]);
    expect(guideMoves(many, key, 0, 'g2g3').map(({ san }) => san)).toEqual([
      'd4',
      'c4',
      'Nc3',
      'Nf3',
      'd3',
      'g3',
    ]);
  });
});

describe('learnerLeft', () => {
  const left = (sans: string[]) => {
    const moves = uciLine(...sans);
    return learnerLeft(gameTheory(SAMPLE, moves, lineKeys(moves))!, 'black');
  };

  it("finds the learner's first move off the guide where the guide recommends one", () => {
    expect(left([...ADVANCE, 'a6'])).toBe(5);
  });

  it("counts a move the guide lists but doesn't recommend as leaving it", () => {
    // 7...Nxe5 is a mistake the guide marks, not its book move.
    expect(left([...TRAP, 'Nxe5'])).toBe(TRAP.length);
  });

  it('is undefined while the learner follows the guide, or when the opponent leaves it first', () => {
    expect(left(ADVANCE)).toBeUndefined();
    expect(left(['e4', 'c6', 'a3', 'a6'])).toBeUndefined();
  });
});
