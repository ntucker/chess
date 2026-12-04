import { describe, expect, it } from '@jest/globals';
import { parseSquare } from 'chessops/util';

import { parsePosition, positionKey } from '@/game/replay';
import type { SetupLines } from '@/opportunity/families';

import { wins } from './trapParts';

/** A one-line tree from the position `fen`, the erring side to move: `mistake`, our `answer`, then `then`. */
const tree = (fen: string, mistake: string, answer: string, then?: SetupLines['lines']) => ({
  tree: {
    setup: positionKey(parsePosition(fen)!),
    line: [],
    lines: [{ uci: mistake, cost: 1, answer, ...(then && { then }) }],
  },
  member: { setup: positionKey(parsePosition(fen)!), moves: [mistake], key: '', answer },
});

describe('wins', () => {
  it('names a pawn taken en passant by its square, not the landing square', () => {
    const { tree: lines, member } = tree('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', 'd7d5', 'e5d6');
    expect(wins(lines, member)).toEqual({ role: 'pawn', square: parseSquare('d5') });
  });

  it('names a castled rook by where it stood after the mistake', () => {
    // After ...a6? Nc3 O-O Ba3 a5, the bishop wins the exchange on f8: the rook that stood on h8.
    const { tree: lines, member } = tree('4k2r/p7/8/8/8/8/8/1NB1K3 b k - 0 1', 'a7a6', 'b1c3', [
      { uci: 'e8g8', share: 1, answer: 'c1a3', then: [{ uci: 'a6a5', share: 1 }] },
    ]);
    expect(wins(lines, member)).toEqual({ role: 'rook', square: parseSquare('h8') });
  });
});
