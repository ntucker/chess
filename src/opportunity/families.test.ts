import { describe, expect, it } from '@jest/globals';
import { parseSquare } from 'chessops/util';

import { parsePosition, playMove, positionKey, readPositionKey } from '@/game/replay';
import type { SetupNode } from '@/lesson/lesson';
import { keyAfter, positionAfter as after, readShippedLesson } from '@/lesson/lesson.fixture';

import { guideRows, opportunityGuide } from '@/lesson/opportunityGuide';
import { BC5 } from '@/lesson/opportunityGuide.fixture';
import type { GuideRowPreview } from '@/lesson/view';

import {
  answerGroups,
  familiesOf,
  familyId,
  rowFamily,
  sameTraps,
  type TrapKey,
  trapChipName,
  trapFamilies,
  trapFamily,
  trapKey,
  trapName,
} from './families';

const STAFFORD = readShippedLesson('stafford');
const FAMILIES = trapFamilies(STAFFORD, 2);

describe('trapKey', () => {
  // The Stafford's queen and knight against White's castled king.
  const mate = 'r1b1k2r/ppp2pp1/2p5/2b4p/4P1nq/2NP4/PPP1BPPP/R1BQ1RK1 b kq - 0 9';

  it('names the answer, what it does, its target and our pieces it needs, by side', () => {
    const key = trapKey(parsePosition(mate)!, 'h4h2')!;
    expect(key).toEqual({
      side: 'black',
      role: 'queen',
      to: parseSquare('h2'),
      aim: 'mate',
      check: false,
      targets: [{ role: 'king', square: parseSquare('g1') }],
      backers: [{ role: 'knight', square: parseSquare('g4') }],
    });
    expect(trapName(key)).toBe('Qh2#');
    expect(familyId(key)).toBe('black Qh2# Kg1 +Ng4');
  });

  it('ignores pieces the trap does not need: a mate that takes a pawn is one with the square empty', () => {
    const empty = 'r1b1k2r/ppp2pp1/2p5/2b4p/4P1nq/2NP4/PPP1BPP1/R1BQ1RK1 b kq - 0 9';
    expect(trapKey(parsePosition(empty)!, 'h4h2')).toEqual(trapKey(parsePosition(mate)!, 'h4h2'));
  });

  it('targets the piece a winning capture takes and the king it checks, and names a promotion', () => {
    // White's knight on e5 is loose: ...Qxe5 wins it.
    const loose = parsePosition('r1b1kbnr/pppp1ppp/8/4N1q1/2BnP3/8/PPPP1PPP/RNBQK2R b KQkq - 3 5')!;
    expect(familyId(trapKey(loose, 'g5e5')!)).toBe('black Qxe5 Ne5');
    // The Stafford after 7.Bxd8?: ...Bxf2+ wins the pawn with check, the knight on e4 guarding f2.
    const stafford = after(
      ...['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5', 'Bg5', 'Nxe4'],
      'Bxd8',
    );
    expect(familyId(trapKey(stafford, 'c5f2')!)).toBe('black Bxf2+ Ke1 Pf2 +Ne4');
    const promoting = parsePosition('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1')!;
    expect(trapName(trapKey(promoting, 'b7b8q')!)).toBe('Pb8=Q+');
  });

  it('has none where the answer aims at nothing, and refuses an illegal one', () => {
    expect(trapKey(after('e4', 'd5'), 'e4d5')).toBeUndefined();
    expect(() => trapKey(after('e4', 'd5'), 'e4e6')).toThrow('e4e6 is illegal');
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

  it('splits one mate into its traps by the piece of ours each needs', () => {
    const sizes = (id: string) =>
      FAMILIES.find(({ key }) => familyId(key) === id)?.members.length ?? 0;
    // A knight on g4 guards h2, or a rook on h8 holds the open h-file.
    expect(sizes('black Qh2# Kg1 +Ng4')).toBeGreaterThanOrEqual(2);
    expect(sizes('black Qh2# Kg1 +Rh8')).toBeGreaterThanOrEqual(2);
  });

  it('finds each family again testing only its answer group (`trapFamily`)', () => {
    for (const family of FAMILIES) expect(trapFamily(STAFFORD, 2, family.key)).toEqual(family);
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

  it('keeps two answers to one square at one board, one trap holding the board once', () => {
    const setup = positionKey(parsePosition('4k3/8/8/8/8/8/6K1/R6R b - - 0 1')!);
    const tree = (answer: string, reach: number) => ({
      setup,
      line: [],
      lines: [{ uci: 'e8d8', share: 1, cost: 1, answer }],
      reach,
    });
    const groups = answerGroups([tree('h1d1', 0.1), tree('a1d1', 0.2)]);
    expect(groups.map(({ members }) => members.map(({ answer }) => answer))).toEqual([
      ['a1d1', 'h1d1'],
    ]);
    // Either rook's check is one trap, so it keeps the board by the likelier answer.
    const [trap, ...rest] = familiesOf(groups);
    expect(rest).toEqual([]);
    expect(familyId(trap.key)).toBe('white Rd1+ Kd8');
    expect(trap.members.map(({ answer }) => answer)).toEqual(['a1d1']);
  });

  it('groups answers to one square by the piece that plays them', () => {
    const setup = positionKey(parsePosition('4k3/8/8/8/8/8/1N4K1/R7 b - - 0 1')!);
    const lines = ['a1d1', 'b2d1'].map((answer) => ({ uci: 'e8d8', share: 1, cost: 1, answer }));
    const groups = answerGroups(
      lines.map((line) => ({ setup, line: [], lines: [line], reach: 1 })),
    );
    expect(groups.map(({ answer }) => answer.role)).toEqual(['rook', 'knight']);
  });

  it("lists each family's members the likeliest reached first", () => {
    for (const { members } of FAMILIES) {
      const reach = members.map(({ reach }) => reach ?? -1);
      expect(reach).toEqual([...reach].sort((a, b) => b - a));
    }
  });
});

describe('sameTraps', () => {
  const board = ({ key, answer }: { key: string; answer: string }) => ({ key, answer });
  const mate = FAMILIES.find(({ key }) => familyId(key) === 'black Qh2# Kg1 +Rh8')!.members;

  it('holds the boards that are one trap, each board once, and no trap of one board', () => {
    const [first, second] = mate.map(board);
    expect(sameTraps([first, first])).toEqual([]);
    expect(sameTraps([first, second, first])).toEqual([[first, second]]);
  });

  it('splits boards whose answers land alike into their traps: ...Qh2# beside a knight on g4 or a rook on h8', () => {
    const knight = FAMILIES.find(({ key }) => familyId(key) === 'black Qh2# Kg1 +Ng4')!.members;
    const boards = [...mate.slice(0, 2), ...knight.slice(0, 2)].map(board);
    expect(sameTraps(boards)).toEqual([boards.slice(0, 2), boards.slice(2)]);
  });
});

describe('rowFamily', () => {
  const guide = opportunityGuide(STAFFORD, keyAfter(...BC5), 2)!;
  const rows = guideRows(guide).filter((row) => row !== undefined);
  const families = new Map(
    rows.flatMap((row) => {
      const family = rowFamily(STAFFORD, 2, guide, row);
      return family ? [[row.id, family] as const] : [];
    }),
  );
  const rowOf = (id: string) => rows.find((row) => row.id === id)!;
  const familyOf = (key: TrapKey) =>
    FAMILIES.find((family) => familyId(family.key) === familyId(key));
  /** The position after a board's mistake. */
  const afterMistake = ({ at, reply }: GuideRowPreview) => {
    const after = readPositionKey(at)!;
    playMove(after, reply!);
    return after;
  };

  it("gives a mistake row its family's boards, its own first, each a mistake answered by the family's key", () => {
    expect(families.size).toBeGreaterThan(0);
    for (const [id, { key, boards }] of families) {
      const row = rowOf(id);
      expect(row.cost).toBeDefined();
      expect(boards[0]).toMatchObject({ reply: row.move.uci, answer: row.answer!.uci });
      expect(boards.length).toBeGreaterThanOrEqual(2);
      boards.forEach((board, index) => {
        expect(board.step).toEqual({ row: id, index });
        expect(trapKey(afterMistake(board), board.answer!)).toEqual(key);
      });
    }
  });

  it('orders the other boards as their family does, the likeliest reached first', () => {
    for (const [id, { key, boards }] of families) {
      const others = familyOf(key)!.members.filter((member) => member.key !== rowOf(id).after);
      expect(boards.slice(1).map((board) => positionKey(afterMistake(board)))).toEqual(
        others.map((member) => member.key),
      );
    }
  });

  it('gives no family to a mistake whose trap is nowhere else', () => {
    for (const row of rows) {
      if (row.cost === undefined || !row.answer || families.has(row.id)) continue;
      const key = trapKey(readPositionKey(row.after)!, row.answer.uci);
      const members = (key && familyOf(key)?.members) ?? [];
      expect(members.filter((member) => member.key !== row.after)).toEqual([]);
    }
  });
});

describe('trapChipName', () => {
  it("names a piece's move as a move is written, a pawn's without its letter", () => {
    expect(trapChipName(trapKey(after('e4', 'Nf6', 'Nc3', 'Nd5'), 'e4d5')!)).toBe('xd5');
    const pos = parsePosition('r1b1k2r/ppp2pp1/2p5/2b4p/4P1nq/2NP4/PPP1BPPP/R1BQ1RK1 b kq - 0 9')!;
    expect(trapChipName(trapKey(pos, 'h4h2')!)).toBe('Qh2#');
  });
});
