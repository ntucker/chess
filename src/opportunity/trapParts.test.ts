import { describe, expect, it } from '@jest/globals';
import { Chess } from 'chessops/chess';
import { makeSquare, parseSquare, parseUci } from 'chessops/util';

import { parsePosition, playMove, readPositionKey } from '@/game/replay';
import { readShippedLesson, uciLine } from '@/lesson/lesson.fixture';

import { trapFamilies } from './families';
import { trapParts } from './trapParts';

/** The position after `sans` from the start. */
const after = (...sans: string[]) => {
  const pos = Chess.default();
  for (const uci of uciLine(...sans)) playMove(pos, uci);
  return pos;
};

/** `trapParts`, its squares named. */
const named = (pos: Chess, answer: string) => {
  const { targets, backers, boxers } = trapParts(pos, answer);
  return {
    targets: targets.map(makeSquare),
    backers: backers.map(makeSquare),
    boxers: boxers.map(({ square, ...rest }) => ({ square: makeSquare(square), ...rest })),
  };
};

const STAFFORD = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6'];

describe('trapParts', () => {
  it("marks a mate's king, the piece guarding the mating square, and what keeps the king in", () => {
    // 8.Qf3? Qh2#: the g4 knight guards h2, and the f1 rook keeps the king off f1.
    const pos = after(...STAFFORD, 'Nc3', 'Bc5', 'Bc4', 'Ng4', 'O-O', 'Qh4', 'Qf3');
    expect(named(pos, 'h4h2')).toEqual({
      targets: ['g1'],
      backers: ['g4'],
      // A knight on f1 would guard h2, and nothing there frees the king.
      boxers: [{ square: 'f1', color: 'white', roles: ['bishop', 'rook', 'queen'] }],
    });
  });

  it('marks the pieces a mate in the middle needs', () => {
    // 8.Bxc8? Qxf2#: the c5 bishop guards f2, and the d1 queen keeps the king off d1.
    const pos = after(...STAFFORD, 'd3', 'Bc5', 'Be2', 'Ng4', 'Bxg4', 'Qh4', 'Bxc8');
    expect(named(pos, 'h4f2')).toMatchObject({
      targets: ['e1'],
      backers: ['c5'],
      boxers: [{ square: 'd1', color: 'white' }],
    });
  });

  it('marks what a quiet move goes on to win, and the piece it works with', () => {
    // 6.Bc4? Ng4: the knight and the c5 bishop both hit f2.
    const pos = after(...STAFFORD, 'Nc3', 'Bc5', 'Bc4');
    expect(named(pos, 'f6g4')).toEqual({ targets: ['f2'], backers: ['c5'], boxers: [] });
  });

  it('aims a check only at what it wins once they answer it', () => {
    // 1.Bb5+: the queen hits the h5 knight, but the g6 pawn takes it back
    // once Black has answered the check.
    const pos = parsePosition('4k3/2p5/6p1/7n/8/8/8/3Q1BK1 w - - 0 1')!;
    expect(named(pos, 'f1b5').targets).toEqual(['e8']);
  });

  it('says what the answer does: mates, wins the piece it takes, hits, or nothing', () => {
    const qh2 = after(...STAFFORD, 'Nc3', 'Bc5', 'Bc4', 'Ng4', 'O-O', 'Qh4', 'Qf3');
    expect(trapParts(qh2, 'h4h2').aim).toEqual({ kind: 'mate' });
    // A hanging rook taken with check: the arrow's head names the rook, so only the king is a target.
    const rook = parsePosition('4k3/8/8/8/r7/8/8/3QK3 w - - 0 1')!;
    expect(trapParts(rook, 'd1a4')).toMatchObject({
      aim: { kind: 'wins', takes: parseSquare('a4'), check: true },
      targets: [parseSquare('e8')],
    });
    // En passant takes the pawn behind the landing square.
    const passant = parsePosition('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')!;
    expect(trapParts(passant, 'e5d6').aim).toEqual({
      kind: 'wins',
      takes: parseSquare('d5'),
      check: false,
    });
    const ng4 = after(...STAFFORD, 'Nc3', 'Bc5', 'Bc4');
    expect(trapParts(ng4, 'f6g4').aim).toEqual({
      kind: 'hits',
      check: false,
      targets: [parseSquare('f2')],
    });
    expect(trapParts(Chess.default(), 'e2e4').aim).toBeUndefined();
  });

  it('never marks the piece the answer takes, en passant too', () => {
    // exd6+ wins the pawn with check while the bishop holds d6.
    const checking = parsePosition('8/2k5/8/3pP3/5B2/8/8/4K3 w - d6 0 1')!;
    expect(named(checking, 'e5d6')).toEqual({ targets: ['c7'], backers: ['f4'], boxers: [] });
  });

  it('marks nothing where nothing tests the answer: a quiet move that wins nothing next', () => {
    expect(named(Chess.default(), 'e2e4')).toEqual({ targets: [], backers: [], boxers: [] });
  });

  it("never marks the answer's own squares or a king it doesn't aim at, on every Stafford mistake", () => {
    for (const { members } of trapFamilies(readShippedLesson('stafford'), 2)) {
      for (const { key, answer } of members) {
        const pos = readPositionKey(key)!;
        const move = parseUci(answer)!;
        const { targets, backers, boxers } = trapParts(pos, answer);
        const marked = [...targets, ...backers, ...boxers.map(({ square }) => square)];
        expect(marked).not.toContain('from' in move ? move.from : -1);
        expect(marked).not.toContain(move.to);
        for (const square of [...backers, ...boxers.map(({ square }) => square)])
          expect([key, pos.board.getRole(square)]).not.toEqual([key, 'king']);
        expect(new Set(marked).size).toBe(marked.length);
      }
    }
  });
});
