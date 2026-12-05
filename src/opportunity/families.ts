/**
 * Trap families (docs/plans/trap-families.md): the mistakes in a lesson's
 * set-up trees that one punishing move answers, wherever they stand. Example:
 * in the Stafford, ...Qh2# mates after 10.c3 and after 10.Nbd2, so those two
 * mistakes are one family. Derived from the stored trees, nothing stored.
 */
import type { Chess } from 'chessops/chess';
import type { Role, Square } from 'chessops/types';
import { makeSquare, parseUci, roleToChar } from 'chessops/util';

import { type Color, playMove, positionKey, readPositionKey, type TakenRole } from '@/game/replay';
import { cached } from '@/lesson/cache';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { lessonOpportunities } from '@/lesson/opportunities';
import {
  bandLines,
  type GuideLines,
  guideRows,
  type OpportunityGuide,
} from '@/lesson/opportunityGuide';
import { setupTree } from '@/lesson/setupTree';
import type { GuideRowPreview } from '@/lesson/view';

/**
 * What makes two punishing moves one trap, by side: the piece that moves, its
 * landing square, what it takes and promotes to, and whether it checks or
 * mates. Squares, not pieces' starting squares, so ...Qh2# from d6 and from
 * h4 are one. A pawn a check or a mate takes isn't part of the key: the check
 * or mate is the trap, so ...Qxh2# and ...Qh2# are one. A quiet move keeps
 * it, since winning the pawn is then the point: ...Qxe5 and ...Qe5 are two.
 */
export interface TrapKey {
  /** The punishing side. */
  readonly side: Color;
  readonly role: Role;
  readonly to: Square;
  readonly takes?: TakenRole;
  readonly promotes?: Role;
  readonly ends?: 'check' | 'mate';
}

/** The key of `answer`, legal in `position` (`TrapKey`). */
export function trapKey(position: Chess, answer: Uci): TrapKey {
  const after = position.clone();
  const played = playMove(after, answer);
  const move = parseUci(answer);
  if (!played || !move || !('from' in move))
    throw new Error(`${answer} is no move at ${positionKey(position)}`);
  const { color: side, role } = position.board.get(move.from)!;
  const ends = played.san.endsWith('#') ? 'mate' : played.san.endsWith('+') ? 'check' : undefined;
  // A pawn a check or mate takes stays out of the key (`TrapKey`).
  const takes = ends && played.captured === 'pawn' ? undefined : played.captured;
  return {
    side,
    role,
    to: move.to,
    ...(takes && { takes }),
    ...(move.promotion && { promotes: move.promotion }),
    ...(ends && { ends }),
  };
}

/** A piece's letter in a key or a report: `N` for a knight, `P` for a pawn. */
export const roleLetter = (role: Role) => roleToChar(role).toUpperCase();

/** `key` written as one move, the piece it takes after the `x`: `Qh2#`, `QxPb2`, `BxNf2+`. */
export const trapName = (key: TrapKey): string =>
  keyMove(key, roleLetter(key.role), key.takes && `x${roleLetter(key.takes)}`);

/**
 * `key` as its chip names it, written as a move is, which the learner's
 * notation draws: `Qh2#`, `Bxd4`, a pawn's `xd5`.
 */
export const trapChipName = (key: TrapKey): string =>
  keyMove(key, key.role === 'pawn' ? '' : roleLetter(key.role), key.takes && 'x');

/** `key`'s move from its piece's letter and what it writes for a capture. */
function keyMove({ to, promotes, ends }: TrapKey, piece: string, takes: string | undefined) {
  const mark = ends === 'mate' ? '#' : ends === 'check' ? '+' : '';
  return `${piece}${takes ?? ''}${makeSquare(to)}${promotes ? `=${roleLetter(promotes)}` : ''}${mark}`;
}

/** `key` as one string, equal for equal keys: `black Qh2#`. */
export const familyId = (key: TrapKey) => `${key.side} ${trapName(key)}`;

/** A mistake on a set-up's lines and its answer: a "?" row of the opportunity guide's tree. */
export interface TrapMember {
  /** The set-up whose lines hold it. */
  readonly setup: PositionKey;
  /** The moves from the set-up through the mistake. */
  readonly moves: readonly Uci[];
  /** The position after the mistake, where the answer is played. */
  readonly key: PositionKey;
  readonly answer: Uci;
  /**
   * The share of the band's games at the board that get here, by the
   * erring side's moves alone: the set-up's reach, where known, times its
   * replies' shares on the way. Undefined without a band or counts.
   */
  readonly reach?: number;
}

/** The mistakes one punishing move answers (`TrapKey`), one per position, the likeliest reached first. */
export interface TrapFamily {
  readonly key: TrapKey;
  readonly members: readonly TrapMember[];
}

/**
 * A mistake row's family as its chip steps through it (docs/plans/trap-families.md,
 * piece C): each member's board, the row's own first, then the others, the
 * likeliest reached first. A board is a guide row's preview of the position the
 * mistake is played in, with the mistake and its answer drawn.
 */
export interface RowFamily {
  readonly key: TrapKey;
  readonly boards: readonly GuideRowPreview[];
}

const rowFamilies = new WeakMap<OpportunityGuide, Map<string, ReadonlyMap<string, RowFamily>>>();

/**
 * The family of each of `guide`'s answered mistake rows, by the row's id,
 * where `lesson`'s set-up trees in `band` hold the same trap at another
 * position (`trapFamilies`); a row whose trap is nowhere else has none.
 * Works for a saved or found set-up's guide too: its rows join the lesson's
 * families by their keys. Worked out once per guide and band, `guide` being
 * one of `lesson`'s.
 */
export function guideFamilies(
  lesson: Lesson,
  band: number | undefined,
  guide: OpportunityGuide,
): ReadonlyMap<string, RowFamily> {
  return cached(rowFamilies, guide, `${band}`, () => {
    const byId = new Map(
      trapFamilies(lesson, band).map((family) => [familyId(family.key), family]),
    );
    const found = new Map<string, RowFamily>();
    for (const row of guideRows(guide)) {
      if (row?.cost === undefined || !row.answer) continue;
      const key = trapKey(readPositionKey(row.after)!, row.answer.uci);
      const others = byId.get(familyId(key))?.members.filter((member) => member.key !== row.after);
      if (!others?.length) continue;
      // A row's path ends with its answer, a member's moves with the mistake.
      const own = { setup: guide.key, moves: row.path.slice(0, -1), answer: row.answer.uci };
      const boards = [own, ...others].map((member, index) => ({
        ...memberBoard(member),
        step: { row: row.id, index },
      }));
      found.set(row.id, { key, boards });
    }
    return found;
  });
}

/**
 * The board of `family` a press of its chip shows after board `shown`, none
 * shown counting as the row's own: the first press shows the likeliest of the
 * others, since the row's own is what pointing at the row previews.
 */
export const nextBoard = ({ boards }: RowFamily, shown?: number) =>
  boards[((shown ?? 0) + 1) % boards.length];

/**
 * `member`'s board: the position its mistake is played in, with the mistake
 * and the answer. Kept per member, since each mistake row of a family shows them.
 */
function memberBoard(member: Pick<TrapMember, 'setup' | 'moves' | 'answer'>): GuideRowPreview {
  const kept = memberBoards.get(member);
  if (kept) return kept;
  const { setup, moves, answer } = member;
  const at = moves.slice(0, -1).reduce(played, readPositionKey(setup)!);
  const board = {
    kind: 'guideRow',
    at: positionKey(at),
    reply: moves.at(-1),
    mistake: true,
    answer,
  } as const;
  memberBoards.set(member, board);
  return board;
}
const memberBoards = new WeakMap<Pick<TrapMember, 'setup' | 'moves' | 'answer'>, GuideRowPreview>();

/** A set-up's lines read in one band (`GuideLines`), the moves into it, and how likely the board reaches it, where known. */
export interface SetupLines {
  readonly setup: PositionKey;
  /** The moves from the start through the entering move. */
  readonly line: readonly Uci[];
  readonly lines: GuideLines;
  readonly reach?: number;
}

const familiesByLesson = new WeakMap<Lesson, Map<string, TrapFamily[]>>();

/**
 * Every answered mistake on `lesson`'s set-up trees in families, the largest
 * first; `band` (an index into the lesson's rating bands) orders them by
 * reach from the lesson's start (`lessonOpportunities`). Worked out once per
 * lesson and band.
 */
export function trapFamilies(lesson: Lesson, band: number | undefined): TrapFamily[] {
  return cached(familiesByLesson, lesson, `${band}`, () =>
    familiesOf(lessonSetupLines(lesson, band)),
  );
}

/**
 * Each set-up the lesson's opportunity list holds, its tree (`setupTree`)
 * read in `band` as the guide reads it, with its reach there.
 */
export function lessonSetupLines(lesson: Lesson, band: number | undefined): SetupLines[] {
  const reach = new Map(
    lessonOpportunities(lesson, band, []).setups.map(({ key, reach }) => [key, reach]),
  );
  // The line in, without a band, as the guide takes it.
  return lessonOpportunities(lesson, undefined, []).setups.flatMap(({ key, line }) => {
    const tree = setupTree(lesson, key);
    return tree ? [{ setup: key, line, lines: bandLines(tree, band), reach: reach.get(key) }] : [];
  });
}

/** The families of the answered mistakes on `trees` (`trapFamilies`). */
export function familiesOf(trees: readonly SetupLines[]): TrapFamily[] {
  const families = new Map<string, { key: TrapKey; members: Map<PositionKey, TrapMember> }>();
  for (const tree of trees) {
    for (const { member, key } of mistakesOn(tree)) {
      const id = familyId(key);
      const family = families.get(id) ?? { key, members: new Map() };
      families.set(id, family);
      // One member per position: a mistake reached on several trees counts once, by its likeliest way there.
      const kept = family.members.get(member.key);
      if (!kept || (member.reach ?? -1) > (kept.reach ?? -1))
        family.members.set(member.key, member);
    }
  }
  return [...families.values()]
    .map(({ key, members }) => ({ key, members: [...members.values()].sort(byReach) }))
    .sort(
      (a, b) => b.members.length - a.members.length || reachSum(b.members) - reachSum(a.members),
    );
}

const byReach = (a: TrapMember, b: TrapMember) => (b.reach ?? -1) - (a.reach ?? -1);
const reachSum = (members: readonly TrapMember[]) =>
  members.reduce((sum, { reach }) => sum + (reach ?? 0), 0);

/**
 * Each answered mistake on `tree`'s lines, with its answer's key. Only the
 * erring side's replies carry shares, so the punishing side's moves count as
 * certain.
 */
function* mistakesOn({
  setup,
  lines,
  reach,
}: SetupLines): Generator<{ member: TrapMember; key: TrapKey }> {
  const visit = function* (
    replies: GuideLines,
    position: Chess,
    moves: readonly Uci[],
    reached: number | undefined,
  ): Generator<{ member: TrapMember; key: TrapKey }> {
    for (const { uci, share, cost, answer, then } of replies) {
      const after = played(position, uci);
      const line = [...moves, uci];
      const here = reached === undefined || share === undefined ? undefined : reached * share;
      if (!answer) continue;
      if (cost !== undefined) {
        yield {
          member: {
            setup,
            moves: line,
            key: positionKey(after),
            answer,
            ...(here !== undefined && { reach: here }),
          },
          key: trapKey(after, answer),
        };
      }
      if (then) yield* visit(then, played(after, answer), [...line, answer], here);
    }
  };
  yield* visit(lines, readPositionKey(setup)!, [], reach);
}

/** The position after `uci` at `position`, without writing its SAN as `playMove` does. */
function played(position: Chess, uci: Uci): Chess {
  const move = parseUci(uci);
  if (!move || !position.isLegal(move))
    throw new Error(`${uci} is illegal at ${positionKey(position)}`);
  const after = position.clone();
  after.play(move);
  return after;
}
