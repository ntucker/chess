import { describe, expect, it } from '@jest/globals';

import { NAMED_MOVE, splitMoves, splitPieceLetters } from './notation';

describe('NAMED_MOVE', () => {
  // Each match as [number, `..` after it, `...` with no number, SAN].
  const read = (text: string) =>
    [...text.matchAll(new RegExp(NAMED_MOVE, 'g'))].map(([, number, dots, bare, san]) => [
      number ?? '',
      dots ?? '',
      bare ?? '',
      san,
    ]);

  it('reads ... right after a move, but no bare move glued to a word, a dot or a route', () => {
    expect(read('Qxd4...Qxd4 and 12...Nf6, not Qxd4Nf6, x5.e4, Nb1-d2 or the Nf3-file')).toEqual([
      ['', '', '', 'Qxd4'],
      ['', '', '...', 'Qxd4'],
      ['12', '..', '', 'Nf6'],
    ]);
  });

  it('reads each move of a sequence joined by hyphens, but no square of a route', () => {
    expect(
      read('Ne5-Nxf7-Qf5, Bc4-O-O, but not g2-g4, Na6-c7, the e5-pawn or a d4-Queen trade'),
    ).toEqual([
      ['', '', '', 'Ne5'],
      ['', '', '', 'Nxf7'],
      ['', '', '', 'Qf5'],
      ['', '', '', 'Bc4'],
      ['', '', '', 'O-O'],
    ]);
  });

  it('reads a move beside an evaluation sign or a dash', () => {
    expect(read('10.Kxf3-+ or it--c4--now')).toEqual([
      ['10', '', '', 'Kxf3'],
      ['', '', '', 'c4'],
    ]);
  });
});

describe('splitMoves', () => {
  it('cuts out each move with its number', () => {
    expect(splitMoves('5.d3')).toEqual(['', '5.d3', '']);
    expect(splitMoves('Tal (4.h4) & Bayonet Attack: 4...Nf6')).toEqual([
      'Tal (',
      '4.h4',
      ') & Bayonet Attack: ',
      '4...Nf6',
      '',
    ]);
    expect(splitMoves('Giuoco Piano')).toEqual(['Giuoco Piano']);
  });
});

describe('splitPieceLetters', () => {
  it("cuts out a move's piece letter", () => {
    expect(splitPieceLetters('Qb6')).toEqual(['', 'Q', 'b6']);
    expect(splitPieceLetters('23…Qb6')).toEqual(['23…', 'Q', 'b6']);
    expect(splitPieceLetters('12...Nf6')).toEqual(['12...', 'N', 'f6']);
    expect(splitPieceLetters('Ra3-Rg3')).toEqual(['', 'R', 'a3-', 'R', 'g3']);
    expect(splitPieceLetters('Nbd7')).toEqual(['', 'N', 'bd7']);
    expect(splitPieceLetters('R1e2')).toEqual(['', 'R', '1e2']);
    expect(splitPieceLetters('Qh4xe1+')).toEqual(['', 'Q', 'h4xe1+']);
  });

  it("cuts out a promotion's piece", () => {
    expect(splitPieceLetters('exd8=Q+')).toEqual(['exd8=', 'Q', '+']);
    expect(splitPieceLetters('b1=N')).toEqual(['b1=', 'N', '']);
  });

  it('leaves pawn moves and castling whole', () => {
    expect(splitPieceLetters('exd5')).toEqual(['exd5']);
    expect(splitPieceLetters('O-O-O')).toEqual(['O-O-O']);
  });

  it('finds every move in a sentence and leaves its words alone', () => {
    expect(splitPieceLetters('Found with Nf3, on try 2.')).toEqual([
      'Found with ',
      'N',
      'f3, on try 2.',
    ]);
    expect(splitPieceLetters('Bayonet Attack: after 9.Ne1 Nd7, Black Queens up')).toEqual([
      'Bayonet Attack: after 9.',
      'N',
      'e1 ',
      'N',
      'd7, Black Queens up',
    ]);
    expect(splitPieceLetters('KQRBN and Ka')).toEqual(['KQRBN and Ka']);
    expect(splitPieceLetters('a =Q, a Nf3-file, ANf3')).toEqual(['a =Q, a Nf3-file, ANf3']);
  });
});
