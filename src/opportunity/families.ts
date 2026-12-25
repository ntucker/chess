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

import {
  type Color,
  playUnchecked,
  positionKey,
  readBoardKey,
  readPositionKey,
} from '@/game/replay';
import { groupBy } from '@/group';
import { cached } from '@/lesson/cache';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { lessonOpportunities } from '@/lesson/opportunities';
import {
  bandLines,
  type GuideLines,
  type GuideReply,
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
const answerOf = (position: Chess, answer: Uci): TrapAnswer =>
  moveAnswer(position, legalMove(position, answer));

/** `move`'s `TrapAnswer` in `position`, where it is legal. */
function moveAnswer(position: Chess, move: NormalMove): TrapAnswer {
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

/** A board where a mistake was just played, and the answer that punishes it. */
export interface MistakeBoard {
  /** The position after the mistake. */
  readonly key: PositionKey;
  readonly answer: Uci;
}

/** A mistake on a set-up's lines and its answer: a "?" row of the opportunity guide's tree. */
export interface TrapMember extends MistakeBoard {
  /** The set-up whose lines hold it. */
  readonly setup: PositionKey;
  /** The moves from the set-up through the mistake. */
  readonly moves: readonly Uci[];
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

const rowFamilies = new WeakMap<OpportunityGuide, Map<string, RowFamily | undefined>>();

/**
 * The family of `row`, one of `guide`'s rows, where it is an answered mistake
 * whose trap `lesson`'s set-up trees in `band` hold at another position too
 * (`trapFamily`); none for any other row. Works for a saved or found set-up's
 * guide too: its rows join the lesson's families by their keys. Asked row by
 * row, as the guide shows them, since a big guide's rows each test many boards;
 * worked out once per row and band, `guide` being one of `lesson`'s.
 */
export function rowFamily(
  lesson: Lesson,
  band: number | undefined,
  guide: OpportunityGuide,
  row: GuideReply,
): RowFamily | undefined {
  const { cost, answer } = row;
  if (cost === undefined || !answer) return undefined;
  return cached(rowFamilies, guide, `${band} ${row.id}`, () => {
    const key = trapKey(readPositionKey(row.after)!, answer.uci);
    const others =
      key && trapFamily(lesson, band, key)?.members.filter((member) => member.key !== row.after);
    if (!key || !others?.length) return undefined;
    // A row's path ends with its answer, a member's moves with the mistake.
    const own = { setup: guide.key, moves: row.path.slice(0, -1), answer: answer.uci };
    const boards = [memberBoard(own), ...others.map(keptBoard)].map((board, index) => ({
      ...board,
      step: { row: row.id, index },
    }));
    return { key, boards };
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
  // `moves` come from a guide row or a set-up tree: lines the lesson checker passed or the app's own walk played.
  const at = playUnchecked(readPositionKey(setup)!, ...moves.slice(0, -1));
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

const landingsByLesson = new WeakMap<Lesson, Map<string, ReadonlyMap<string, Landing>>>();
const groupsByLanding = new WeakMap<Landing, Map<string, ReadonlyMap<string, AnswerGroup>>>();
const familiesByLesson = new WeakMap<Lesson, Map<string, TrapFamily[]>>();
const familiesByGroup = new WeakMap<AnswerGroup, Map<string, TrapFamily | undefined>>();

/** `lesson`'s answered mistakes in `band` by `landingId`: worked out once per lesson and band. */
const landingsOf = (lesson: Lesson, band: number | undefined) =>
  cached(landingsByLesson, lesson, `${band}`, () => landings(lessonSetupLines(lesson, band)));

/** `landing`'s answer groups (`groupsAt`), played out the first time they are asked for. */
const groupsOnce = (landing: Landing) =>
  cached(groupsByLanding, landing, '', () => groupsAt(landing));

/**
 * Every answered mistake on `lesson`'s set-up trees in families, the largest
 * first; `band` (an index into the lesson's rating bands) orders them by
 * reach from the lesson's start (`lessonOpportunities`). Tests every board,
 * so for one row's family use `trapFamily`. Worked out once per lesson and band.
 */
export function trapFamilies(lesson: Lesson, band: number | undefined): TrapFamily[] {
  return cached(familiesByLesson, lesson, `${band}`, () =>
    familiesOf(
      [...landingsOf(lesson, band).values()].flatMap((landing) => [
        ...groupsOnce(landing).values(),
      ]),
    ),
  );
}

/**
 * The family with `key` on `lesson`'s set-up trees in `band`, if any: of
 * `trapFamilies`, playing out only the mistakes answered on `key`'s landing
 * square (`groupsAt`), and testing only those answered by its piece whose
 * boards hold its targets and backers. Worked out once per key.
 */
export function trapFamily(
  lesson: Lesson,
  band: number | undefined,
  key: TrapKey,
): TrapFamily | undefined {
  const landing = landingsOf(lesson, band).get(landingId(key));
  const group = landing && groupsOnce(landing).get(answerId(key));
  const id = familyId(key);
  // A board without the key's pieces can't share it: a cheap test before `trapKey`'s.
  return (
    group &&
    cached(familiesByGroup, group, id, () =>
      trapsAmong(group.members.filter((member) => holdsPieces(member.key, key))).get(id),
    )
  );
}

/** Whether the position at `at` holds each of `key`'s targets and backers on its square. */
function holdsPieces(at: PositionKey, { targets, backers }: TrapKey): boolean {
  // The board alone: a whole position's parse costs most of the test without a JIT.
  const board = readBoardKey(at);
  return [...targets, ...backers].every(({ role, square }) => board.getRole(square) === role);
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

const answerId = (answer: TrapAnswer) => `${answer.side} ${answer.role} ${landingId(answer)}`;

/** The part of an `answerId` the answer's move alone tells, without its board. */
const landingId = ({ to, promotes }: Pick<TrapAnswer, 'to' | 'promotes'>) =>
  `${to} ${promotes ?? ''}`;

/**
 * The answered mistakes on `trees` in `AnswerGroup`s, a mistake reached on
 * several trees once, by its likeliest way there. Trees store their answers
 * apart, so one position can hold two moves to the same square: both stay,
 * since each may be its own trap.
 */
export const answerGroups = (trees: readonly SetupLines[]): AnswerGroup[] =>
  [...landings(trees).values()].flatMap((landing) => [...groupsAt(landing).values()]);

/** A `TrapMember` as its tree's moves tell it: no board played out yet. */
type Unplayed = Omit<TrapMember, 'key'>;

/** Answered mistakes whose answers land on one square (`landingId`), as found on the trees, in order. */
type Landing = readonly Unplayed[];

/**
 * The answered mistakes on `trees` by `landingId`. Playing every mistake out
 * would cost more than drawing a guide without a JIT (Hermes), and one row's
 * family needs one landing's, so each is played only when asked for (`groupsAt`).
 */
function landings(trees: readonly SetupLines[]): ReadonlyMap<string, Landing> {
  return groupBy(trees.flatMap(mistakesOn), ({ answer }) => {
    const { to, promotion } = parseUci(answer) as NormalMove;
    return landingId({ to, promotes: promotion });
  });
}

/** `landing`'s mistakes, each played out, in `AnswerGroup`s by `answerId`. */
function groupsAt(landing: Landing): ReadonlyMap<string, AnswerGroup> {
  const setups = new Map<PositionKey, Chess>();
  const played = landing.map((mistake) => {
    const { setup, moves } = mistake;
    if (!setups.has(setup)) setups.set(setup, readPositionKey(setup)!);
    // The trees' moves are the checker's or the app's walk's: legal.
    const at = playUnchecked(setups.get(setup)!.clone(), ...moves);
    return {
      answer: moveAnswer(at, parseUci(mistake.answer) as NormalMove),
      member: { ...mistake, key: positionKey(at) },
    };
  });
  return new Map(
    [...groupBy(played, ({ answer }) => answerId(answer))].map(([id, group]) => [
      id,
      { answer: group[0].answer, members: likeliestEach(group.map(({ member }) => member)) },
    ]),
  );
}

/** `members`, one per position and answer, the likeliest reached first. */
function likeliestEach(members: readonly TrapMember[]): TrapMember[] {
  const kept = new Map<string, TrapMember>();
  for (const member of members) {
    const id = `${member.key} ${member.answer}`;
    const other = kept.get(id);
    if (!other || byReach(member, other) < 0) kept.set(id, member);
  }
  return [...kept.values()].sort(byReach);
}

const trapsByGroup = new WeakMap<AnswerGroup, Map<string, ReadonlyMap<string, TrapFamily>>>();

/** `board`'s `TrapKey`, kept: each family asked for in a board's group reads it. */
const boardTrapKey = (board: MistakeBoard) =>
  cached(boardTrapKeys, board, '', () => trapKey(readPositionKey(board.key)!, board.answer));
const boardTrapKeys = new WeakMap<MistakeBoard, Map<string, TrapKey | undefined>>();

/** `group`'s traps by `familyId` (`trapsAmong`), worked out once per group. */
const trapsIn = (group: AnswerGroup): ReadonlyMap<string, TrapFamily> =>
  cached(trapsByGroup, group, '', () => trapsAmong(group.members));

/**
 * `boards`' traps by `familyId`, each board tested once; a board whose answer
 * aims at nothing joins none, and a trap holds each position once, by the
 * first of `boards` there.
 */
function trapsAmong<M extends MistakeBoard>(
  boards: readonly M[],
): Map<string, { key: TrapKey; members: M[] }> {
  const found = new Map<string, { key: TrapKey; members: M[] }>();
  for (const board of boards) {
    const key = boardTrapKey(board);
    if (!key) continue;
    const id = familyId(key);
    const trap = found.get(id) ?? { key, members: [] };
    found.set(id, trap);
    if (!trap.members.some(({ key: at }) => at === board.key)) trap.members.push(board);
  }
  return found;
}

/**
 * The boards of `boards` that are one trap (`TrapKey`), each trap with two or
 * more, each board once. A board is tested only where another's answer
 * moves the same piece to the same square, so a lone answer costs nothing.
 * Example: in the Stafford's 5.d3 Bc5 guide, ...Bxg4 taking a queen on g4
 * after 10.Qxg4? and after 14.Qxg4?.
 */
export function sameTraps(boards: readonly MistakeBoard[]): MistakeBoard[][] {
  const byAnswer = groupBy(boards, ({ key, answer }) =>
    answerId(answerOf(readPositionKey(key)!, answer)),
  );
  return [...byAnswer.values()]
    .filter((group) => group.length > 1)
    .flatMap((group) => [...trapsAmong(group).values()].map(({ members }) => members))
    .filter((members) => members.length > 1);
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
 * Each answered mistake on `tree`'s lines. Only the erring side's replies
 * carry shares, so the punishing side's moves count as certain.
 */
function mistakesOn({ setup, lines, reach }: SetupLines): Unplayed[] {
  const found: Unplayed[] = [];
  const visit = (replies: GuideLines, moves: readonly Uci[], reached: number | undefined) => {
    for (const { uci, share, cost, answer, then } of replies) {
      if (!answer) continue;
      const line = [...moves, uci];
      const here = reached === undefined || share === undefined ? undefined : reached * share;
      if (cost !== undefined)
        found.push({ setup, moves: line, answer, ...(here !== undefined && { reach: here }) });
      if (then) visit(then, [...line, answer], here);
    }
  };
  visit(lines, [], reach);
  return found;
}

/** `uci` as a move legal at `position`; throws where it isn't. */
function legalMove(position: Chess, uci: Uci): NormalMove {
  const move = parseUci(uci);
  if (!move || !('from' in move) || !position.isLegal(move))
    throw new Error(`${uci} is illegal at ${positionKey(position)}`);
  return move;
}
