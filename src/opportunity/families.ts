/**
 * Trap families (docs/plans/trap-families.md): the mistakes in a lesson's
 * set-up trees that are one trap, wherever they stand. Example: in the
 * Stafford, ...Qh2# mating with a knight on g4 guarding h2 is one family,
 * and ...Qh2# mating with a rook on h8 down the open h-file is another.
 * Derived from the stored trees, nothing stored.
 */
import type { Chess } from 'chessops/chess';
import type { NormalMove, Role, Square } from 'chessops/types';
import { makeSquare, opposite, parseUci, roleToChar } from 'chessops/util';

import { type Color, positionKey, readPositionKey } from '@/game/replay';
import { cached } from '@/lesson/cache';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { lessonOpportunities } from '@/lesson/opportunities';
import { bandLines, type GuideLines } from '@/lesson/opportunityGuide';
import { setupTree } from '@/lesson/setupTree';

import { type Aim, trapParts } from './trapParts';

/**
 * One trap, by side: the piece the answer moves and its landing square, what
 * it does (`aim`), what it aims at and the pieces of ours it can't work
 * without, each a piece on its square (`trapParts`). Every other piece is
 * irrelevant, so ...Qh2# from d6 and from h4, or taking a pawn on h2 or not,
 * is one trap where the king and our needed pieces stand alike. Their pieces
 * that box a king in differ by board, so they aren't keyed. A capture that
 * wins material is `wins`, its targets the piece it takes and the king if it
 * checks; one that mates is `mate`.
 */
export interface TrapKey extends TrapAnswer {
  readonly aim: TrapAim;
  /** Their pieces it aims at: the king it checks or mates, the piece it wins by taking, the pieces it leaves to win. */
  readonly targets: readonly Placed[];
  /** Our pieces it needs. */
  readonly backers: readonly Placed[];
}

/** The part of a `TrapKey` the board alone gives: the punishing side, the piece it moves and its landing square. */
export interface TrapAnswer {
  readonly side: Color;
  readonly role: Role;
  readonly to: Square;
  readonly promotes?: Role;
}

/** A piece on its square, in a `TrapKey`; its color follows from the key's side. */
export interface Placed {
  readonly role: Role;
  readonly square: Square;
}

/** What a trap does (`Aim`), a check apart from a threat. */
export type TrapAim = 'mate' | 'check' | 'wins' | 'hits';

/**
 * The key of `answer` in `position` (`TrapKey`); none where it aims at
 * nothing (`trapParts`): a quiet move that wins nothing next. Throws where
 * `answer` is illegal there.
 */
export function trapKey(position: Chess, answer: Uci): TrapKey | undefined {
  const played = answerOf(position, answer);
  const { aim, targets, backers } = trapParts(position, answer);
  if (!aim) return undefined;
  // Sorted by square, so equal sets are equal keys.
  const placed = (squares: readonly Square[]) =>
    [...squares]
      .sort((a, b) => a - b)
      .map((square) => ({ role: position.board.getRole(square)!, square }));
  return {
    ...played,
    aim: trapAim(aim),
    targets: placed(aim.kind === 'wins' ? [aim.takes, ...checked(position, answer)] : targets),
    backers: placed(backers),
  };
}

const trapAim = (aim: Aim): TrapAim =>
  aim.kind === 'hits' ? (aim.check ? 'check' : 'hits') : aim.kind;

/** The king `answer` checks in `position`, if it checks. */
const checked = (position: Chess, answer: Uci): Square[] =>
  played(position, answer).isCheck() ? [position.board.kingOf(opposite(position.turn))!] : [];

/** `answer`'s `TrapAnswer` in `position`. */
function answerOf(position: Chess, answer: Uci): TrapAnswer {
  const move = legalMove(position, answer);
  const { color: side, role } = position.board.get(move.from)!;
  return { side, role, to: move.to, ...(move.promotion && { promotes: move.promotion }) };
}

/** A piece's letter in a key: `N` for a knight, `P` for a pawn. */
const roleLetter = (role: Role) => roleToChar(role).toUpperCase();

/** `piece` written like `Ng4`. */
const placedName = ({ role, square }: Placed) => `${roleLetter(role)}${makeSquare(square)}`;

/** `key`'s answer written as one move, what it does after it: `Qh2#`, `Qxa8`, `Bf2+`, `Pb8=Q+`. */
export function trapName({ role, to, promotes, aim, targets }: TrapKey): string {
  const checks = aim === 'check' || targets.some((piece) => piece.role === 'king');
  const mark = aim === 'mate' ? '#' : checks ? '+' : '';
  return `${roleLetter(role)}${aim === 'wins' ? 'x' : ''}${makeSquare(to)}${promotes ? `=${roleLetter(promotes)}` : ''}${mark}`;
}

/** `key` as one string, equal for equal keys, our needed pieces after `+`: `black Qh2# Kg1 +Ng4`. */
export const familyId = (key: TrapKey) =>
  [
    `${key.side} ${trapName(key)}`,
    ...key.targets.map(placedName),
    ...key.backers.map((piece) => `+${placedName(piece)}`),
  ].join(' ');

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

/** The mistakes that are one trap (`TrapKey`), one per position, the likeliest reached first. */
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

const groupsByLesson = new WeakMap<Lesson, Map<string, ReadonlyMap<string, AnswerGroup>>>();
const familiesByLesson = new WeakMap<Lesson, Map<string, TrapFamily[]>>();

/** `lesson`'s answer groups in `band` (`answerGroups`), by `answerId`, worked out once per lesson and band. */
const lessonGroups = (lesson: Lesson, band: number | undefined) =>
  cached(groupsByLesson, lesson, `${band}`, () => {
    const groups = answerGroups(lessonSetupLines(lesson, band));
    return new Map(groups.map((group) => [answerId(group.answer), group]));
  });

/**
 * Every answered mistake on `lesson`'s set-up trees in families, the largest
 * first; `band` (an index into the lesson's rating bands) orders them by
 * reach from the lesson's start (`lessonOpportunities`). Tests every board,
 * so for one row's family use `trapFamily`. Worked out once per lesson and band.
 */
export function trapFamilies(lesson: Lesson, band: number | undefined): TrapFamily[] {
  return cached(familiesByLesson, lesson, `${band}`, () =>
    familiesOf([...lessonGroups(lesson, band).values()]),
  );
}

/**
 * The family with `key` on `lesson`'s set-up trees in `band`, if any: of
 * `trapFamilies`, testing only the boards whose answer has `key`'s piece and
 * landing square.
 */
export function trapFamily(
  lesson: Lesson,
  band: number | undefined,
  key: TrapKey,
): TrapFamily | undefined {
  const group = lessonGroups(lesson, band).get(answerId(key));
  return group && trapsIn(group).get(familyId(key));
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

/**
 * Answered mistakes whose answers share a side, piece and landing square:
 * read from the board alone, so cheap. Every member of a trap is in one group,
 * since a `TrapKey` holds all three.
 */
export interface AnswerGroup {
  readonly answer: TrapAnswer;
  /** One per position, the likeliest reached first. */
  readonly members: readonly TrapMember[];
}

const answerId = ({ side, role, to, promotes }: TrapAnswer) =>
  `${side} ${role} ${to} ${promotes ?? ''}`;

/** The answered mistakes on `trees` in `AnswerGroup`s, a mistake reached on several trees once, by its likeliest way there. */
export function answerGroups(trees: readonly SetupLines[]): AnswerGroup[] {
  const groups = new Map<string, { answer: TrapAnswer; members: Map<PositionKey, TrapMember> }>();
  for (const tree of trees) {
    for (const { member, answer } of mistakesOn(tree)) {
      const id = answerId(answer);
      const group = groups.get(id) ?? { answer, members: new Map() };
      groups.set(id, group);
      const kept = group.members.get(member.key);
      if (!kept || (member.reach ?? -1) > (kept.reach ?? -1)) group.members.set(member.key, member);
    }
  }
  return [...groups.values()].map(({ answer, members }) => ({
    answer,
    members: [...members.values()].sort(byReach),
  }));
}

const trapsByGroup = new WeakMap<AnswerGroup, ReadonlyMap<string, TrapFamily>>();

/** `group`'s traps by `familyId`, each board tested once; a member whose answer aims at nothing joins none. */
function trapsIn(group: AnswerGroup): ReadonlyMap<string, TrapFamily> {
  const kept = trapsByGroup.get(group);
  if (kept) return kept;
  const found = new Map<string, { key: TrapKey; members: TrapMember[] }>();
  for (const member of group.members) {
    const key = trapKey(readPositionKey(member.key)!, member.answer);
    if (!key) continue;
    const id = familyId(key);
    const trap = found.get(id) ?? { key, members: [] };
    found.set(id, trap);
    trap.members.push(member);
  }
  trapsByGroup.set(group, found);
  return found;
}

/** `groups` split into their traps (`TrapKey`), the largest first, then the likeliest reached. */
export const familiesOf = (groups: readonly AnswerGroup[]): TrapFamily[] =>
  groups
    .flatMap((group) => [...trapsIn(group).values()])
    .sort(
      (a, b) => b.members.length - a.members.length || reachSum(b.members) - reachSum(a.members),
    );

const byReach = (a: TrapMember, b: TrapMember) => (b.reach ?? -1) - (a.reach ?? -1);
const reachSum = (members: readonly TrapMember[]) =>
  members.reduce((sum, { reach }) => sum + (reach ?? 0), 0);

/**
 * Each answered mistake on `tree`'s lines, with its answer's side, piece and
 * landing square. Only the erring side's replies carry shares, so the
 * punishing side's moves count as certain.
 */
function* mistakesOn({
  setup,
  lines,
  reach,
}: SetupLines): Generator<{ member: TrapMember; answer: TrapAnswer }> {
  const visit = function* (
    replies: GuideLines,
    position: Chess,
    moves: readonly Uci[],
    reached: number | undefined,
  ): Generator<{ member: TrapMember; answer: TrapAnswer }> {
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
          answer: answerOf(after, answer),
        };
      }
      if (then) yield* visit(then, played(after, answer), [...line, answer], here);
    }
  };
  yield* visit(lines, readPositionKey(setup)!, [], reach);
}

/** The position after `uci` at `position`, without writing its SAN as `playMove` does. */
function played(position: Chess, uci: Uci): Chess {
  const move = legalMove(position, uci);
  const after = position.clone();
  after.play(move);
  return after;
}

/** `uci` as a move legal at `position`; throws where it isn't. */
function legalMove(position: Chess, uci: Uci): NormalMove {
  const move = parseUci(uci);
  if (!move || !('from' in move) || !position.isLegal(move))
    throw new Error(`${uci} is illegal at ${positionKey(position)}`);
  return move;
}
