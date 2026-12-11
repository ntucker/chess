/**
 * Trap families (docs/plans/trap-families.md): the mistakes in a lesson's
 * set-up trees that are one trap, wherever they stand. Example: in the
 * Stafford, ...Qh2# mating with a knight on g4 guarding h2 is one family,
 * and ...Qh2# mating with a rook on h8 down the open h-file is another.
 * Derived from the stored trees, nothing stored.
 */
import type { Chess } from 'chessops/chess';
import type { NormalMove, Role, Square } from 'chessops/types';
import { makeSquare, parseUci, roleToChar } from 'chessops/util';

import { type Color, positionKey, readPositionKey } from '@/game/replay';
import { groupBy } from '@/group';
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

import { type Aim, trapParts } from './trapParts';

/**
 * One trap, by side: the piece the answer moves and its landing square, what
 * it does (`aim`), what it aims at and the pieces of ours it can't work
 * without, each a piece on its square (`trapParts`). Every other piece is
 * irrelevant, so ...Qh2# from d6 and from h4, or taking a pawn on h2 or not,
 * is one trap where the king and our needed pieces stand alike. Their pieces
 * that box a king in differ by board, so they aren't keyed.
 */
export interface TrapKey extends TrapAnswer {
  /** What it does (`Aim`): mates, wins what it takes, or else checks or leaves pieces to win (`hits`). */
  readonly aim: Aim['kind'];
  /** Whether it checks, short of mate. */
  readonly check: boolean;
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
    aim: aim.kind,
    check: aim.kind !== 'mate' && aim.check,
    targets: placed(aim.kind === 'wins' ? [aim.takes, ...targets] : targets),
    backers: placed(backers),
  };
}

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
export function trapName({ role, to, promotes, aim, check }: TrapKey): string {
  const mark = aim === 'mate' ? '#' : check ? '+' : '';
  return `${roleLetter(role)}${aim === 'wins' ? 'x' : ''}${makeSquare(to)}${promotes ? `=${roleLetter(promotes)}` : ''}${mark}`;
}

/**
 * `key` as its chip names it, written as a move is, which the learner's
 * notation draws: `Qh2#`, `Bxd4`, a pawn's `xd5`.
 */
export const trapChipName = (key: TrapKey): string =>
  key.role === 'pawn' ? trapName(key).slice(1) : trapName(key);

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
 * position (`trapFamily`); a row whose trap is nowhere else has none.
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
    const found = new Map<string, RowFamily>();
    for (const row of guideRows(guide)) {
      if (row?.cost === undefined || !row.answer) continue;
      const key = trapKey(readPositionKey(row.after)!, row.answer.uci);
      const others =
        key && trapFamily(lesson, band, key)?.members.filter((member) => member.key !== row.after);
      if (!key || !others?.length) continue;
      // A row's path ends with its answer, a member's moves with the mistake.
      const own = { setup: guide.key, moves: row.path.slice(0, -1), answer: row.answer.uci };
      const boards = [memberBoard(own), ...others.map(keptBoard)].map((board, index) => ({
        ...board,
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

/** `member`'s board: the position its mistake is played in, with the mistake and the answer. */
function memberBoard({
  setup,
  moves,
  answer,
}: Pick<TrapMember, 'setup' | 'moves' | 'answer'>): GuideRowPreview {
  const at = moves.slice(0, -1).reduce(played, readPositionKey(setup)!);
  return { kind: 'guideRow', at: positionKey(at), reply: moves.at(-1), mistake: true, answer };
}

/** A family member's board (`memberBoard`), kept, since each of its family's mistake rows shows it. */
const memberBoards = new WeakMap<TrapMember, Map<string, GuideRowPreview>>();
const keptBoard = (member: TrapMember) =>
  cached(memberBoards, member, '', () => memberBoard(member));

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
  /** One per position and answer, the likeliest reached first. */
  readonly members: readonly TrapMember[];
}

const answerId = ({ side, role, to, promotes }: TrapAnswer) =>
  `${side} ${role} ${to} ${promotes ?? ''}`;

/**
 * The answered mistakes on `trees` in `AnswerGroup`s, a mistake reached on
 * several trees once, by its likeliest way there. Trees store their answers
 * apart, so one position can hold two moves to the same square: both stay,
 * since each may be its own trap.
 */
export function answerGroups(trees: readonly SetupLines[]): AnswerGroup[] {
  const groups = new Map<string, { answer: TrapAnswer; members: Map<string, TrapMember> }>();
  for (const tree of trees) {
    for (const { member, answer } of mistakesOn(tree)) {
      const id = answerId(answer);
      const group = groups.get(id) ?? { answer, members: new Map() };
      groups.set(id, group);
      const boardAnswer = `${member.key} ${member.answer}`;
      const kept = group.members.get(boardAnswer);
      if (!kept || (member.reach ?? -1) > (kept.reach ?? -1))
        group.members.set(boardAnswer, member);
    }
  }
  return [...groups.values()].map(({ answer, members }) => ({
    answer,
    members: [...members.values()].sort(byReach),
  }));
}

const trapsByGroup = new WeakMap<AnswerGroup, ReadonlyMap<string, TrapFamily>>();

/**
 * `group`'s traps by `familyId`, each board tested once; a member whose answer
 * aims at nothing joins none, and a trap holds each position once, by its
 * likeliest answer.
 */
function trapsIn(group: AnswerGroup): ReadonlyMap<string, TrapFamily> {
  const known = trapsByGroup.get(group);
  if (known) return known;
  const found = new Map<string, { key: TrapKey; members: TrapMember[] }>();
  for (const member of group.members) {
    const key = trapKey(readPositionKey(member.key)!, member.answer);
    if (!key) continue;
    const id = familyId(key);
    const trap = found.get(id) ?? { key, members: [] };
    found.set(id, trap);
    if (!trap.members.some(({ key: board }) => board === member.key)) trap.members.push(member);
  }
  trapsByGroup.set(group, found);
  return found;
}

/** A board where a mistake was just played, and the answer that punishes it. */
export interface MistakeBoard {
  /** The position after the mistake. */
  readonly key: PositionKey;
  readonly answer: Uci;
}

/**
 * The boards of `boards` that are one trap (`TrapKey`), each trap with two or
 * more, in `boards`' order. A board is tested only where another's answer
 * moves the same piece to the same square, so a lone answer costs nothing.
 * Example: in a Stafford guide, two boards where ...Qh2# mates with a knight
 * on g4 guarding h2.
 */
export function sameTraps(boards: readonly MistakeBoard[]): MistakeBoard[][] {
  const byAnswer = groupBy(boards, ({ key, answer }) =>
    answerId(answerOf(readPositionKey(key)!, answer)),
  );
  return [...byAnswer.values()].flatMap((group) => {
    if (group.length < 2) return [];
    const traps = groupBy(group, ({ key, answer }) => {
      const trap = trapKey(readPositionKey(key)!, answer);
      return trap && familyId(trap);
    });
    traps.delete(undefined);
    return [...traps.values()].filter((trap) => trap.length > 1);
  });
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
