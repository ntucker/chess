import { describe, expect, it } from '@jest/globals';
import { Chess } from 'chessops/chess';
import { parseSquare } from 'chessops/util';

import { parsePosition, playMove, readPositionKey } from '@/game/replay';
import type { SetupNode } from '@/lesson/lesson';
import { readShippedLesson, uciLine } from '@/lesson/lesson.fixture';

import { trapFamilies, trapKey, trapName } from './families';

const STAFFORD = readShippedLesson('stafford');
const FAMILIES = trapFamilies(STAFFORD, 2);

/** The position after `sans` from the start. */
const after = (...sans: string[]) => {
  const pos = Chess.default();
  for (const uci of uciLine(...sans)) playMove(pos, uci);
  return pos;
};

describe('trapKey', () => {
  it('names the piece, its landing square and a mate, by side, not the pawn a mate takes', () => {
    // The Stafford's queen and knight against White's castled king.
    const pos = parsePosition('r1b1k2r/ppp2pp1/2p5/2b4p/4P1nq/2NP4/PPP1BPPP/R1BQ1RK1 b kq - 0 9')!;
    const key = trapKey(pos, 'h4h2');
    expect(key).toEqual({ side: 'black', role: 'queen', to: parseSquare('h2'), ends: 'mate' });
    expect(trapName(key)).toBe('Qh2#');
  });

  it('keeps a piece a check or mate takes, and joins a mate that takes a pawn with one that does not', () => {
    // ...Bxf2+ takes a knight here, then a pawn.
    const knight = parsePosition('rnbqk2r/pppp1ppp/8/2b1p3/4P3/8/PPPP1NPP/RNBQKB1R b KQkq - 0 1')!;
    expect(trapName(trapKey(knight, 'c5f2'))).toBe('BxNf2+');
    const pawn = parsePosition('rnbqk2r/pppp1ppp/8/2b1p3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 0 1')!;
    expect(trapName(trapKey(pawn, 'c5f2'))).toBe('Bf2+');
    // ...Qh2# with the h-pawn gone and ...Qxh2# are one key.
    const empty = parsePosition(
      'r1b1k2r/ppp2pp1/2p5/2b4p/4P1nq/2NP4/PPP1BPP1/R1BQ1RK1 b kq - 0 9',
    )!;
    expect(trapKey(empty, 'h4h2')).toEqual(
      trapKey(
        parsePosition('r1b1k2r/ppp2pp1/2p5/2b4p/4P1nq/2NP4/PPP1BPPP/R1BQ1RK1 b kq - 0 9')!,
        'h4h2',
      ),
    );
  });

  it('names what a quiet move takes, an en passant capture as a pawn, and a promotion', () => {
    expect(trapName(trapKey(after('e4', 'd5'), 'e4d5'))).toBe('PxPd5');
    expect(trapKey(after('e4', 'a6', 'e5', 'd5'), 'e5d6')).toMatchObject({ takes: 'pawn' });
    const promoting = parsePosition('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1')!;
    expect(trapName(trapKey(promoting, 'b7b8q'))).toBe('Pb8=Q+');
  });
});

describe('trapFamilies', () => {
  const members = FAMILIES.flatMap((family) =>
    family.members.map((member) => ({ family, member })),
  );

  it("holds every answered mistake once per position, its answer legal there and of its family's key", () => {
    expect(members.length).toBeGreaterThan(0);
    for (const { family, member } of members) {
      expect(trapKey(readPositionKey(member.key)!, member.answer)).toEqual(family.key);
    }
    for (const { members } of FAMILIES) {
      expect(new Set(members.map(({ key }) => key)).size).toBe(members.length);
    }
  });

  it('spans two or more positions with a mate (Qh2#) and with a check (Bf2+)', () => {
    const named = (name: string) =>
      FAMILIES.find(({ key }) => key.side === 'black' && trapName(key) === name);
    expect(named('Qh2#')?.members.length).toBeGreaterThanOrEqual(2);
    expect(named('Bf2+')?.members.length).toBeGreaterThanOrEqual(2);
  });

  it("reads only the opponent's moves' counts, never ours", () => {
    const counted = (node: SetupNode, erring: boolean): SetupNode => ({
      ...node,
      moves: node.moves.map((move) => ({
        ...move,
        ...(!erring && { games: [9e6, 9e6, 9e6, 9e6, 9e6] }),
        ...(move.then && { then: counted(move.then, !erring) }),
      })),
    });
    const positions = Object.fromEntries(
      Object.entries(STAFFORD.positions).map(([key, position]) => [
        key,
        position.setup?.lines
          ? {
              ...position,
              setup: { ...position.setup, lines: counted(position.setup.lines, true) },
            }
          : position,
      ]),
    );
    expect(trapFamilies({ ...STAFFORD, positions }, 2)).toEqual(FAMILIES);
  });

  it("lists each family's members the likeliest reached first", () => {
    for (const { members } of FAMILIES) {
      const reach = members.map(({ reach }) => reach ?? -1);
      expect(reach).toEqual([...reach].sort((a, b) => b - a));
    }
  });
});
