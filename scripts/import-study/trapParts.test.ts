import { describe, expect, it } from '@jest/globals';
import { parseSquare } from 'chessops/util';

import { parsePosition, positionKey } from '@/game/replay';
import type { SetupLines } from '@/opportunity/families';

import { partsKey, wins } from './trapParts';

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

describe('partsKey', () => {
  it('names what the trap wins and our pieces aimed at it before the mistake, through one piece too', () => {
    // After ...d6? Bxc6+ takes the knight the bishop and, through it, the queen bear on.
    const { tree: lines, member } = tree(
      'r1bqkbnr/pppp1ppp/2n5/1B2p3/Q7/8/PPPP1PPP/RNB1K1NR b KQkq - 0 1',
      'd7d6',
      'b5c6',
    );
    expect(partsKey(lines, member)).toBe('N c6 ← BQ');
  });

  it('names a mated king where the line mates it, by our pieces aimed at that net', () => {
    // After ...h4? Rb7+ Kg8 Ra8#: the knight covers f8 beside g8. The rook on a6 bore only on f7's net.
    const { tree: lines, member } = tree('8/5k1N/R7/7p/8/8/8/KR6 b - - 0 1', 'h5h4', 'b1b7', [
      { uci: 'f7g8', share: 1, answer: 'a6a8' },
    ]);
    expect(partsKey(lines, member)).toBe('K g8 ← N');
  });

  it('does not count a piece of ours the king takes on its mating square', () => {
    // After ...h4? Rb7+ Kxg8 Ra8#: the rook on g8 is gone by the mate, and nothing else aims there.
    const { tree: lines, member } = tree('6R1/5k2/R7/7p/8/8/8/KR6 b - - 0 1', 'h5h4', 'b1b7', [
      { uci: 'f7g8', share: 1, answer: 'a6a8' },
    ]);
    expect(partsKey(lines, member)).toBeUndefined();
  });

  it('gives no key where the line wins nothing', () => {
    const { tree: lines, member } = tree('4k3/p7/8/8/8/8/8/1N2K3 b - - 0 1', 'a7a6', 'b1c3');
    expect(partsKey(lines, member)).toBeUndefined();
  });
});
