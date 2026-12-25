import { describe, expect, it } from '@jest/globals';

import { Chess } from 'chessops/chess';
import { type FenOpts, INITIAL_FEN, makeFen } from 'chessops/fen';
import type { NormalMove } from 'chessops/types';
import { makeUci, parseSquare, parseUci } from 'chessops/util';

import {
  shownMove,
  analyze,
  dropMove,
  fenAfter,
  lastPosition,
  lastStep,
  legalMoveCount,
  legalMoveCountAt,
  legalMoves,
  lineMove,
  lineSans,
  numberedLine,
  numberedMove,
  parsePosition,
  pieceAt,
  placeDests,
  playMove,
  positionKey,
  replay,
  takenRole,
  takenSquare,
  toUci,
} from './replay';

describe('numberedMove', () => {
  it('numbers White’s move with a dot and Black’s with the mark given', () => {
    expect(numberedMove('e4', 1)).toBe('1.e4');
    expect(numberedMove('c6', 2)).toBe('1...c6');
    expect(numberedMove('Nc6', 24, '…')).toBe('12…Nc6');
  });
});

describe('numberedLine', () => {
  it('numbers a line from the first move, or from a Black move', () => {
    expect(numberedLine(['e4', 'c6', 'd4'])).toBe('1.e4 c6 2.d4');
    expect(numberedLine(['d5', 'e5'], 4)).toBe('2...d5 3.e5');
  });
});

describe('playMove', () => {
  it('plays a legal move and describes it', () => {
    const pos = Chess.default();
    expect(playMove(pos, 'g1f3')).toEqual({ uci: 'g1f3', san: 'Nf3', from: 'g1', to: 'f3' });
    expect(pos.turn).toBe('black');
  });

  it('plays nothing for an illegal or unreadable move', () => {
    const pos = Chess.default();
    const before = positionKey(pos);
    expect(playMove(pos, 'e2e5')).toBeUndefined();
    expect(playMove(pos, 'nonsense')).toBeUndefined();
    expect(positionKey(pos)).toBe(before);
  });
});

// What chessops writes for `pos`, which replay's FENs and positionKey match.
const chessopsFen = (pos: Chess, opts?: FenOpts) => makeFen(pos.toSetup(), opts);

describe('replay', () => {
  it('writes the FENs chessops writes, move counters clamped as toSetup clamps them', () => {
    // A halfmove clock past toSetup's 150, a legal en passant capture not
    // taken, castling, and a full move count past 9999.
    const start = parsePosition('4k3/3p4/8/4P3/8/8/8/R3K2R b KQ - 170 9998')!;
    const line = ['d7d5', 'e1g1', 'e8d7', 'a1a7'];
    const pos = start.clone();
    const fens = [chessopsFen(pos)];
    for (const uci of line) {
      pos.play(parseUci(uci)!);
      fens.push(chessopsFen(pos));
    }
    expect(replay(line, start).map((ply) => ply.fen)).toEqual(fens);
  });

  it('returns a position per move, with SAN', () => {
    const plies = replay(['e2e4', 'e7e5', 'g1f3']);
    expect(plies.map((p) => p.move?.san)).toEqual([undefined, 'e4', 'e5', 'Nf3']);
    expect(plies[3].move).toEqual({ uci: 'g1f3', san: 'Nf3', from: 'g1', to: 'f3' });
    expect(plies[3].turn).toBe('black');
  });

  it('stops at the first illegal move', () => {
    expect(replay(['e2e4', 'e2e4', 'e7e5'])).toHaveLength(2);
  });

  it('counts repetitions and ends the game on the third', () => {
    const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    const plies = replay([...shuffle, ...shuffle]);
    expect(plies.map((p) => p.repetitions)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3]);
    expect(analyze(plies[7]).result).toBeUndefined();
    expect(analyze(plies[8]).result).toEqual({ reason: 'threefold repetition' });
  });

  it('plays from a start position, leaving it as it was, as lineSans does', () => {
    const start = parsePosition('4k3/8/8/8/8/8/8/R3K3 w - - 0 1')!;
    const key = positionKey(start);
    expect(replay(['a1a8'], start)[1].move?.san).toBe('Ra8+');
    expect(lineSans(['a1a8'], start)).toEqual(['Ra8+']);
    expect(positionKey(start)).toBe(key);
  });
});

describe('positionKey', () => {
  it('writes what chessops writes, en passant only where a capture there is legal', () => {
    const lines: [fen: string, line: string[]][] = [
      [INITIAL_FEN, []],
      // An en passant capture is legal and not taken; a double step no pawn attacks.
      [INITIAL_FEN, ['e2e4', 'g8f6', 'e4e5', 'd7d5', 'a2a3', 'h7h5']],
      // The pawn that attacks the square can't take: the rook would check its king.
      ['8/2p5/8/KP5r/8/8/8/7k b - - 0 1', ['c7c5']],
      // Castling rights lost one rook at a time; a promotion that takes the queen.
      [INITIAL_FEN, ['h2h4', 'a7a5', 'h1h3', 'a8a6', 'g1f3', 'g8f6', 'e2e3', 'e7e6', 'f1e2']],
      [INITIAL_FEN, ['b2b4', 'h7h5', 'b4b5', 'h5h4', 'b5b6', 'h4h3', 'b6c7', 'h3g2', 'c7d8q']],
    ];
    for (const [fen, line] of lines) {
      const pos = parsePosition(fen)!;
      expect(positionKey(pos)).toBe(chessopsFen(pos, { epd: true }));
      for (const uci of line) {
        pos.play(parseUci(uci)!);
        expect(positionKey(pos)).toBe(chessopsFen(pos, { epd: true }));
      }
    }
  });
});

describe('analyze', () => {
  it('finds checkmate, its winner, and no legal moves', () => {
    const mate = lastPosition(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(mate.result).toEqual({ winner: 'black', reason: 'checkmate' });
    expect(mate.check).toBe(true);
    expect(mate.dests).toEqual({});
  });

  it('lists legal moves by origin square', () => {
    const start = lastPosition([]);
    expect(start.dests.e2).toEqual(['e3', 'e4']);
    expect(Object.keys(start.dests)).toHaveLength(10);
  });
});

describe('legalMoveCountAt', () => {
  it("counts a position's legal moves from its FEN, as legalMoveCount does from the moves", () => {
    // After 3.e5 d5 White can take en passant on d6.
    const line = ['e2e4', 'c7c6', 'e4e5', 'd7d5'];
    const plies = replay(line);
    expect(plies.map(({ fen }) => legalMoveCountAt(fen))).toEqual(
      plies.map((_, n) => legalMoveCount(line.slice(0, n))),
    );
  });
});

describe('fenAfter', () => {
  it('plays a legal move from a position, as the game would', () => {
    const [start, afterE4] = replay(['e2e4']);
    expect(fenAfter(start.fen, 'e2e4')).toBe(afterE4.fen);
  });

  it('plays nothing for a move that is not legal there', () => {
    expect(fenAfter(replay([])[0].fen, 'e2e5')).toBeUndefined();
  });
});

describe('legalMoveCount', () => {
  it('counts each legal move, as many as the start has', () => {
    expect(legalMoveCount([])).toBe(20);
  });

  it('counts none once mated', () => {
    expect(legalMoveCount(['f2f3', 'e7e5', 'g2g4', 'd8h4'])).toBe(0);
  });

  it('counts a promotion as four moves, one per piece', () => {
    // 4...Nbd7: b7 promotes on b8, a8 or c8 (12 moves), beside 29 others.
    expect(legalMoveCount(['e2e4', 'd7d5', 'e4d5', 'c7c6', 'd5c6', 'g8f6', 'c6b7', 'b8d7'])).toBe(
      41,
    );
  });
});

describe('legalMoves', () => {
  it('lists a promotion once per piece, and castling as the king taking its rook', () => {
    const pos = parsePosition('4k3/1P6/8/8/8/8/8/4K2R w K - 0 1')!;
    const ucis = legalMoves(pos).map(makeUci);
    expect(ucis.filter((uci) => uci.startsWith('b7b8'))).toEqual([
      'b7b8q',
      'b7b8r',
      'b7b8b',
      'b7b8n',
    ]);
    expect(ucis).toContain('e1h1');
  });
});

describe('lineMove', () => {
  it.each([
    ['e2e4', 'e2e4'],
    ['e2e5', undefined],
    ['nonsense', undefined],
  ])('%s from the start is %s', (uci, recorded) => {
    expect(lineMove(INITIAL_FEN, uci)).toBe(recorded);
  });

  it('writes castling as the king moving two squares', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(lineMove(fen, 'e1h1')).toBe('e1g1');
    expect(lineMove(fen, 'e1g1')).toBe('e1g1');
    expect(lineMove(fen, 'e1a1')).toBe('e1c1');
  });
});

describe('pieceAt', () => {
  it('finds the piece on a square, or nothing', () => {
    const { fen } = lastPosition(['e2e4']);
    expect(pieceAt(fen, 'e4')).toMatchObject({ role: 'pawn', color: 'white' });
    expect(pieceAt(fen, 'e2')).toBeUndefined();
    expect(pieceAt(fen, 'z9')).toBeUndefined();
  });
});

describe('placeDests', () => {
  const placed = (line: readonly string[]) => {
    const [before, after] = replay(line).slice(-2);
    return placeDests(before.fen, after.fen, after.move!);
  };

  it("gives the moved side's moves in place of its move, the moved piece's by its new square", () => {
    const dests = placed(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4']);
    expect(dests.c4).toContain('b5');
    expect(dests.d1).toEqual(['e2']);
    expect(dests.f1).toBeUndefined();
    // Where the knight could have gone instead of f3: 2.Ne2 and 2.Nh3.
    expect(placed(['e2e4', 'e7e5', 'g1f3']).f3).toEqual(['e2', 'h3']);
  });

  it("leaves out a castling rook and squares the side's own pieces hold after the move", () => {
    const castled = placed(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1']);
    // f1 and g1 hold the rook and king now, and h1 would castle again.
    expect(castled.g1).toEqual(['e2']);
    expect([castled.f1, castled.h1, castled.e1]).toEqual([undefined, undefined, undefined]);
    expect(placed(['e2e3', 'e7e5', 'g1f3']).d1).toEqual(['e2', 'g4', 'h5']);
  });
});

describe('toUci', () => {
  it('promotes pawns to queens and leaves other moves alone', () => {
    const fen = 'r3k3/1P6/8/8/8/8/8/4K1N1 w - - 0 1';
    const ply = { fen, turn: 'white', repetitions: 1 } as const;
    expect(toUci(ply, 'b7', 'a8')).toBe('b7a8q');
    expect(toUci(ply, 'g1', 'f3')).toBe('g1f3');
  });
});

describe('dropMove', () => {
  it('records a drop as the line does: promoting, castling onto the rook, and nothing illegal', () => {
    expect(dropMove('r3k3/1P6/8/8/8/8/8/4K1N1 w - - 0 1', 'b7', 'a8')).toBe('b7a8q');
    const castles = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(dropMove(castles, 'e1', 'h1')).toBe('e1g1');
    expect(dropMove(castles, 'e1', 'g1')).toBe('e1g1');
    expect(dropMove(castles, 'e1', 'e3')).toBeUndefined();
  });
});

describe('shownMove', () => {
  it('names the start, then White’s moves with a dot and Black’s with an ellipsis', () => {
    expect([shownMove(undefined, 0), shownMove('e4', 1), shownMove('c6', 2)]).toEqual([
      'Start',
      '1.e4',
      '1…c6',
    ]);
  });
});

describe('takenRole', () => {
  const taken = (fen: string, uci: string) =>
    takenRole(parsePosition(fen)!, parseUci(uci) as NormalMove);

  it('names the piece a move takes on its square, and none for a quiet move', () => {
    // 1.e4 d5: exd5 takes a pawn; Nf3 takes nothing.
    const fen = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2';
    expect(taken(fen, 'e4d5')).toBe('pawn');
    expect(taken(fen, 'g1f3')).toBeUndefined();
  });

  it('names a pawn for en passant, onto an empty square', () => {
    const fen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
    expect(taken(fen, 'e5f6')).toBe('pawn');
    expect(takenSquare(parsePosition(fen)!, parseUci('e5f6') as NormalMove)).toBe(
      parseSquare('f5'),
    );
  });
});

describe('lastStep', () => {
  it('gives the start, reached by no move, for no moves', () => {
    expect(lastStep([])).toEqual({ key: positionKey(Chess.default()), move: undefined });
  });

  it("gives the line's last position and the move that reached it, not a later step's", () => {
    const { key, move } = lastStep(['e2e4', 'c7c6']);
    expect(key).toBe(positionKey(parsePosition(lastPosition(['e2e4', 'c7c6']).fen)!));
    expect(move).toMatchObject({ from: 'c7', to: 'c6' });
  });
});
