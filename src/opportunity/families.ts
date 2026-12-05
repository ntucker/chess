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
import { bandLines, type GuideLines } from '@/lesson/opportunityGuide';
import { setupTree } from '@/lesson/setupTree';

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
export function trapName({ role, to, takes, promotes, ends }: TrapKey): string {
  const mark = ends === 'mate' ? '#' : ends === 'check' ? '+' : '';
  return `${roleLetter(role)}${takes ? `x${roleLetter(takes)}` : ''}${makeSquare(to)}${promotes ? `=${roleLetter(promotes)}` : ''}${mark}`;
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
