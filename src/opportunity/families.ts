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
import type { Lesson, PositionKey, SetupNode, Uci } from '@/lesson/lesson';
import { lessonOpportunities } from '@/lesson/opportunities';
import { setupTree } from '@/lesson/setupTree';
import { bandShare } from '@/lesson/share';

/**
 * What makes two punishing moves one trap, by side: the piece that moves, its
 * landing square, what it takes and promotes to, and whether it checks or
 * mates. Squares, not pieces' starting squares, so ...Qh2# from d6 and from
 * h4 are one.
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
  return {
    side,
    role,
    to: move.to,
    ...(played.captured && { takes: played.captured }),
    ...(move.promotion && { promotes: move.promotion }),
    ...(ends && { ends }),
  };
}

/** `key` written as one move, the piece it takes after the `x`: `Qh2#`, `QxPh2#`, `BxPf2+`. */
export function trapName({ role, to, takes, promotes, ends }: TrapKey): string {
  const letter = (piece: Role) => roleToChar(piece).toUpperCase();
  const mark = ends === 'mate' ? '#' : ends === 'check' ? '+' : '';
  return `${letter(role)}${takes ? `x${letter(takes)}` : ''}${makeSquare(to)}${promotes ? `=${letter(promotes)}` : ''}${mark}`;
}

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

/** A set-up's tree (`setupTree`) and how likely the board reaches it, where known. */
export interface SetupLines {
  readonly setup: PositionKey;
  readonly lines: SetupNode;
  readonly reach?: number;
}

/**
 * Every answered mistake on `lesson`'s set-up trees in families, the largest
 * first; `band` (an index into the lesson's rating bands) orders them by
 * reach from the lesson's start (`lessonOpportunities`).
 */
export const trapFamilies = (lesson: Lesson, band: number | undefined): TrapFamily[] =>
  familiesOf(lessonSetupLines(lesson, band), band);

/** Each of `lesson`'s set-up trees (`setupTree`), with its reach in `band` where the opportunity list ranks it. */
export function lessonSetupLines(lesson: Lesson, band: number | undefined): SetupLines[] {
  const reach = new Map(
    lessonOpportunities(lesson, band, []).setups.map(({ key, reach }) => [key, reach]),
  );
  return Object.keys(lesson.positions).flatMap((setup): SetupLines[] => {
    const lines = setupTree(lesson, setup);
    return lines ? [{ setup, lines, reach: reach.get(setup) }] : [];
  });
}

/** The families of the answered mistakes on `trees` (`trapFamilies`). */
export function familiesOf(trees: readonly SetupLines[], band: number | undefined): TrapFamily[] {
  const families = new Map<string, { key: TrapKey; members: Map<PositionKey, TrapMember> }>();
  for (const tree of trees) {
    for (const { member, key } of mistakesOn(tree, band)) {
      const id = `${key.side} ${trapName(key)}`;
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

/** Each answered mistake on `tree`'s lines, with its answer's key. */
function* mistakesOn(
  { setup, lines, reach }: SetupLines,
  band: number | undefined,
): Generator<{ member: TrapMember; key: TrapKey }> {
  const start = readPositionKey(setup)!;
  // The erring side moves at the set-up.
  const erring = start.turn;
  const visit = function* (
    node: SetupNode,
    position: Chess,
    moves: readonly Uci[],
    reached: number | undefined,
  ): Generator<{ member: TrapMember; key: TrapKey }> {
    const share = bandShare(node, band);
    for (const move of node.moves) {
      const after = position.clone();
      if (!playMove(after, move.uci))
        throw new Error(`${move.uci} is illegal at ${positionKey(position)}`);
      const line = [...moves, move.uci];
      // Only the erring side's moves carry chances; the punishing side's count as certain.
      const odds = position.turn === erring ? share(move) : 1;
      const here = reached === undefined || odds === undefined ? undefined : reached * odds;
      const answer = move.then?.moves[0]?.uci;
      if (move.cost !== undefined && answer) {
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
      if (move.then) yield* visit(move.then, after, line, here);
    }
  };
  yield* visit(lines, start, [], reach);
}
