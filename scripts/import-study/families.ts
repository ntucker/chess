/**
 * The trap family report (piece A1 of docs/plans/trap-families.md): every
 * answered mistake on a lesson's set-up trees, grouped by the move that
 * punishes it (`trapFamilies`), with a link to each board in the live app.
 * Two checks the plan asks for come after: whether a pawn capture splits one
 * trap (Qh2# and QxPh2#), and the same mistakes grouped instead by our pieces
 * before the mistake and what the trap wins (`partsKey`), an exploratory
 * key the plan's decision 1 weighs. Usage: `USAGE` below.
 *
 * `--from` reads set-ups as `yarn setups` finds them, sharing its answers in
 * .cache/opportunities/, so run that first: from a warm cache this asks for
 * nothing new.
 */
import { join } from 'node:path';

import { attacks, between, kingAttacks } from 'chessops/attacks';
import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { SquareSet } from 'chessops/squareSet';
import type { Role, Square } from 'chessops/types';
import { makeSquare, parseUci, roleToChar } from 'chessops/util';

import { percent } from '@/analysis/quality';
import { siteUrl } from '@/files/basePath';
import { VALUES } from '@/game/material';
import {
  type Color,
  COLORS,
  opposite,
  parseMoves,
  playMove,
  readPositionKey,
  withTurn,
} from '@/game/replay';
import {
  type Lesson,
  type PositionKey,
  ratingBandIndex,
  type SetupNode,
  type Uci,
} from '@/lesson/lesson';
import {
  familiesOf,
  type SetupLines,
  type TrapFamily,
  type TrapKey,
  type TrapMember,
  lessonSetupLines,
  trapName,
} from '@/opportunity/families';
import { findSetups } from '@/opportunity/setups';
import { walkTo } from '@/opportunity/walk';
import { positionHref } from '@/review/address';
import { exchangeGain } from '@/review/exchange';

import { args, flag, numberedAfter, write } from './cli';
import { linesTo, startOf } from './engineCheck';
import { FIND_BAND, positionHost, settleFind } from './finderHost';
import { counted, reply } from './guideSetups';
import { readLessonFile } from './register';
import { mergeLines, withAnswers } from './setupLines';

const USAGE =
  'Usage: yarn families <lesson> [--band 1400] [--examples 3] [--json] [--out report.md]\n' +
  '       yarn families --from "<moves>" --side white|black [--band 1400] [--engines 4] [--examples 3] [--json] [--out report.md]';

const ROOT = join(__dirname, '../..');

/** Where the report's set-ups come from: their trees, the side they are for, and the moves from the start to each. */
interface Source {
  readonly title: string;
  readonly side: Color;
  readonly start: Chess;
  readonly trees: readonly SetupLines[];
  readonly families: readonly TrapFamily[];
  readonly lineTo: (setup: PositionKey) => readonly Uci[];
}

async function main() {
  const lessonId = args[0]?.startsWith('--') ? undefined : args[0];
  const from = flag('from');
  const examples = Number(flag('examples') ?? 3);
  const rating = Number(flag('band') ?? FIND_BAND);
  const source = lessonId
    ? lessonSource(readLessonFile(join(ROOT, `assets/lessons/${lessonId}.json`)), rating)
    : from !== undefined
      ? await movesSource(
          from,
          COLORS.find((color) => color === flag('side')),
          rating,
        )
      : undefined;
  if (!source) {
    console.error(USAGE);
    process.exit(1);
  }
  const report = familyReport(source, examples);
  write(args.includes('--json') ? JSON.stringify(report, null, 2) : markdown(report), flag('out'));
}

function lessonSource(lesson: Lesson, rating: number): Source {
  const band = ratingBandIndex(lesson.popularity?.ratingBands ?? [], rating);
  const start = startOf(lesson);
  const lines = linesTo(lesson);
  const trees = lessonSetupLines(lesson, band);
  return {
    title: `${lesson.title} (${lesson.side}), lichess ${lesson.popularity?.ratingBands[band] ?? rating} band`,
    side: lesson.side,
    start,
    trees,
    families: familiesOf(trees, band),
    lineTo: (setup) => lines.get(setup)?.line ?? [],
  };
}

/** The set-ups `yarn setups --from <moves> --side <side>` finds, each tree as a lesson would store it in one band. */
async function movesSource(moves: string, side: Color | undefined, band: number) {
  if (!side) return undefined;
  const start = Chess.default();
  const line = parseMoves(moves, start);
  const host = await positionHost({ from: 'lichess', band }, Number(flag('engines') ?? 1));
  try {
    const fen = makeFen(start.toSetup());
    const { setups } = await settleFind(host, () =>
      findSetups({ start: fen, line, side, answers: host.answers }),
    );
    const trees: SetupLines[] = [];
    const lineTo = new Map<PositionKey, Uci[]>();
    for (const setup of setups) {
      const into = [...line, ...setup.line];
      const entered = walkTo(fen, into)!;
      const merged = mergeLines([setup.lines], [0]).lines;
      if (!merged) continue;
      const answered = withAnswers(merged, entered, (cue) => reply(host.answers, cue));
      const lines = await counted(answered, entered, [host], () => undefined);
      trees.push({ setup: entered.key, lines, reach: setup.reach });
      lineTo.set(entered.key, into);
    }
    return {
      title: `${side} after ${numberedAfter(start, [], line)}, lichess ${band} band`,
      side,
      start,
      trees,
      // The trees count one band's games (the host's), at index 0.
      families: familiesOf(trees, 0),
      lineTo: (setup: PositionKey) => lineTo.get(setup) ?? [],
    } satisfies Source;
  } finally {
    host.stop();
  }
}

/** A board in the report: the position before the mistake, the mistake and its answer, and its link in the live app. */
interface Example {
  readonly label: string;
  readonly href: string;
  readonly fen: string;
  readonly mistake: Uci;
  readonly answer: Uci;
}

/** A family, or a group by our set-up's pieces, as the report shows it: its name, how many positions, and a few boards. */
interface ReportGroup {
  readonly name: string;
  readonly positions: number;
  readonly examples: readonly Example[];
  /** The punishing moves a group by our set-up's pieces holds. */
  readonly answers?: readonly string[];
}

/** What the report says (`--json` writes it as it is). */
interface FamilyReport {
  readonly title: string;
  readonly setups: number;
  /** Answered mistakes, once per position and punishing move. */
  readonly mistakes: number;
  /** The families spanning two or more positions, largest first, and how many mistakes they hold. */
  readonly families: readonly ReportGroup[];
  readonly inFamilies: number;
  /** Pairs of families one pawn capture on the landing square splits (Qh2# and QxPh2#), largest first. */
  readonly pawnPairs: readonly (readonly [ReportGroup, ReportGroup])[];
  readonly parts: PartsReport;
}

/** The mistakes grouped by our set-up's pieces (`partsKey`). */
interface PartsReport {
  /** The groups spanning two or more positions, largest first, and how many mistakes they hold. */
  readonly groups: readonly ReportGroup[];
  readonly inGroups: number;
  /** Mistakes without a key: their line wins nothing, or none of our pieces bear on what it wins. */
  readonly unknown: number;
  /** How many groups a family of two or more positions falls into, on average. */
  readonly spread: number;
}

function familyReport(source: Source, examples: number): FamilyReport {
  const { families, trees } = source;
  const group = (name: string, members: readonly TrapMember[]): ReportGroup => ({
    name,
    positions: members.length,
    examples: distinctBoards(members.map((member) => example(source, member))).slice(0, examples),
  });
  const named = (family: TrapFamily) =>
    group(`${family.key.side} ${trapName(family.key)}`, family.members);
  const shared = families.filter(({ members }) => members.length > 1);
  return {
    title: source.title,
    setups: trees.length,
    mistakes: sum(families.map(({ members }) => members.length)),
    families: shared.map(named),
    inFamilies: sum(shared.map(({ members }) => members.length)),
    pawnPairs: pawnPairs(families).map(([quiet, pawn]) => [named(quiet), named(pawn)] as const),
    parts: partsReport(source, group),
  };
}

/** `examples` without those whose board before the mistake an earlier one already shows. */
const distinctBoards = (examples: readonly Example[]) =>
  examples.filter(({ fen }, at) => examples.findIndex((other) => other.fen === fen) === at);

/** `part` of `whole` as a percentage, none of nothing. */
const share = (part: number, whole: number) => (whole ? percent(part / whole) : '0%');

const sum = (values: readonly number[]) => values.reduce((total, n) => total + n, 0);

function markdown(report: FamilyReport): string {
  const links = ({ examples }: ReportGroup) =>
    examples.map(({ label, href }) => `[${label}](${href})`).join(', ');
  const { parts } = report;
  const pairSize = ([a, b]: readonly [ReportGroup, ReportGroup]) => a.positions + b.positions;
  return [
    `# Trap families: ${report.title}`,
    '',
    `${report.setups} set-ups. ${report.mistakes} answered mistakes, counted once per position and punishing move. ${report.inFamilies} of them (${share(report.inFamilies, report.mistakes)}) are in the ${report.families.length} families that span two or more positions.`,
    '',
    "Key: the punishing piece, what it takes after the `x` (P pawn, N knight, B bishop, R rook, Q queen), its landing square, `+` check, `#` mate. Each link opens the board before the mistake; step forward for the mistake, then the answer. Members are listed the likeliest reached first (by the opponent's moves only).",
    '',
    '| Family | Positions | Boards |',
    '| --- | --- | --- |',
    ...report.families.map(
      (family) => `| ${family.name} | ${family.positions} | ${links(family)} |`,
    ),
    '',
    '## Pawn captures',
    '',
    report.pawnPairs.length
      ? `${report.pawnPairs.length} punishing moves come both with and without taking a pawn on the landing square, holding ${sum(report.pawnPairs.map(pairSize))} positions between them. Merging each pair, the largest first: ${report.pawnPairs
          .slice(0, 12)
          .map(
            ([quiet, pawn]) =>
              `${quiet.name} (${quiet.positions}) + ${pawn.name} (${pawn.positions})`,
          )
          .join(', ')}.`
      : 'No punishing move comes both with and without taking a pawn.',
    '',
    "## By our set-up's pieces",
    '',
    `Key: what the trap wins (the king where it mates, else the most valuable piece our moves take on the answer's line, following the opponent's likeliest replies, else the most valuable piece we would win next where the line stops) and our pieces, not pawns, aimed at it before the mistake: attacking its square (for a king, its square or one beside it), through one piece, or attacking a piece of theirs that guards it. Example: "N c6 ← BQ" is a knight on c6 that a bishop and the queen bear on.`,
    '',
    `${parts.groups.length} groups span two or more positions and hold ${parts.inGroups} of ${report.mistakes} mistakes (${share(parts.inGroups, report.mistakes)}); ${parts.groups.filter(({ answers }) => (answers?.length ?? 0) > 1).length} of them mix two or more punishing moves. ${parts.unknown} mistakes have no key: their line wins nothing, or none of our pieces bear on what it wins. A family of two or more positions falls into ${parts.spread.toFixed(1)} groups on average.`,
    '',
    '| Wins ← our pieces | Positions | Punishing moves | Boards |',
    '| --- | --- | --- | --- |',
    ...parts.groups
      .slice(0, 40)
      .map(
        (group) =>
          `| ${group.name} | ${group.positions} | ${group.answers?.join(' ')} | ${links(group)} |`,
      ),
    '',
  ].join('\n');
}

/** `member`'s board before the mistake, with its link in the live app: the mistake and the answer are there to step through. */
function example(source: Source, member: TrapMember): Example {
  const into = [...source.lineTo(member.setup), ...member.moves];
  const before = source.start.clone();
  for (const uci of into.slice(0, -1)) playMove(before, uci);
  return {
    label: numberedAfter(source.start, into.slice(0, -1), [into.at(-1)!, member.answer]),
    href: siteUrl(positionHref([...into, member.answer], into.length - 1, source.side)),
    fen: makeFen(before.toSetup()),
    mistake: into.at(-1)!,
    answer: member.answer,
  };
}

/**
 * The families whose keys differ only in taking a pawn on the landing
 * square (Qh2# and QxPh2#), which the plan's risks name, as pairs (without,
 * with), the most positions first.
 */
function pawnPairs(families: readonly TrapFamily[]): (readonly [TrapFamily, TrapFamily])[] {
  const id = ({ side, role, to, promotes, ends }: TrapKey) =>
    `${side} ${role} ${to} ${promotes} ${ends}`;
  const quiet = new Map(
    families.filter(({ key }) => !key.takes).map((family) => [id(family.key), family]),
  );
  const size = ([a, b]: readonly [TrapFamily, TrapFamily]) => a.members.length + b.members.length;
  return families
    .flatMap((family) => {
      const other = family.key.takes === 'pawn' && quiet.get(id(family.key));
      return other ? [[other, family] as const] : [];
    })
    .sort((a, b) => size(b) - size(a));
}

/**
 * The same mistakes grouped by our set-up's pieces instead (decision 1's
 * alternative, `partsKey`), to see whether that key joins what the issue
 * calls one trap (Bxb7 after 7.Ba6 and Ne5 after 7.Bb5 in the London
 * 6.Qa4).
 */
function partsReport(
  source: Source,
  group: (name: string, members: readonly TrapMember[]) => ReportGroup,
): PartsReport {
  const groups = new Map<string, { members: TrapMember[]; answers: Set<string> }>();
  // How many groups each family of two or more positions falls into.
  const spread: number[] = [];
  let unknown = 0;
  for (const family of source.families) {
    const keys = new Set<string>();
    for (const member of family.members) {
      const tree = source.trees.find(({ setup }) => setup === member.setup);
      const key = tree && partsKey(tree, member);
      if (!key) {
        unknown++;
        continue;
      }
      keys.add(key);
      const found = groups.get(key) ?? { members: [], answers: new Set() };
      groups.set(key, found);
      found.members.push(member);
      found.answers.add(trapName(family.key));
    }
    if (family.members.length > 1) spread.push(keys.size);
  }
  const shared = [...groups]
    .filter(([, { members }]) => members.length > 1)
    .sort((a, b) => b[1].members.length - a[1].members.length);
  return {
    groups: shared.map(([key, { members, answers }]) => ({
      ...group(key, members),
      answers: [...answers],
    })),
    inGroups: sum(shared.map(([, { members }]) => members.length)),
    unknown,
    spread: spread.length ? sum(spread) / spread.length : 0,
  };
}

const value = (role: Role) => (role === 'king' ? 100 : VALUES[role]);
const letter = (role: Role) => roleToChar(role).toUpperCase();

/**
 * `member`'s group by our set-up's pieces (see `partsReport`), or undefined
 * where its line on `tree` wins nothing.
 */
function partsKey(tree: SetupLines, member: TrapMember): string | undefined {
  const before = readPositionKey(tree.setup)!;
  for (const uci of member.moves.slice(0, -1)) playMove(before, uci);
  const mistake = parseUci(member.moves.at(-1)!);
  if (!mistake || !('from' in mistake)) return undefined;
  const us = opposite(before.turn);
  const won = wins(tree, member);
  if (!won) return undefined;
  // The piece's square before the mistake, where the mistake moved it.
  const square =
    won.square === mistake.to &&
    won.role !== 'king' &&
    before.board.get(mistake.from)?.role === won.role
      ? mistake.from
      : won.square;
  const at = won.role === 'king' ? before.board.kingOf(opposite(us))! : square;
  const zone = won.role === 'king' ? kingAttacks(at).with(at) : SquareSet.fromSquare(at);
  const aimed = [...before.board[us].diff(before.board.pawn).diff(before.board.king)].filter(
    (from) => aims(before, from, zone, at),
  );
  if (!aimed.length) return undefined;
  const roles = aimed
    .map((from) => letter(before.board.get(from)!.role))
    .sort()
    .join('');
  return `${letter(won.role)} ${makeSquare(at)} ← ${roles}`;
}

/** Whether our piece on `from` in `pos` bears on `zone`: attacks it, through one piece, or attacks a guard of `target`. */
function aims(pos: Chess, from: Square, zone: SquareSet, target: Square): boolean {
  const piece = pos.board.get(from)!;
  const occupied = pos.board.occupied;
  const hits = attacks(piece, from, occupied);
  if (hits.intersects(zone)) return true;
  const slider = piece.role === 'bishop' || piece.role === 'rook' || piece.role === 'queen';
  const through =
    slider &&
    [...zone].some(
      (square) =>
        attacks(piece, from, SquareSet.empty()).has(square) &&
        between(from, square).intersect(occupied).size() === 1,
    );
  if (through) return true;
  const theirs = pos.board[opposite(piece.color)];
  return [...theirs.intersect(hits)].some(
    (guard) => guard !== target && attacks(pos.board.get(guard)!, guard, occupied).has(target),
  );
}

/** A piece of theirs a trap wins, by its square after the mistake. */
interface Won {
  readonly role: Role;
  readonly square: Square;
}

/**
 * What `member`'s answer line on `tree` wins, following the opponent's
 * likeliest reply each turn: their king where it mates, else the most
 * valuable piece of theirs our moves take, else what we would win next
 * where the line stops (`threatened`).
 */
function wins(tree: SetupLines, member: TrapMember): Won | undefined {
  const pos = readPositionKey(tree.setup)!;
  let node: SetupNode | undefined = tree.lines;
  for (const uci of member.moves) {
    playMove(pos, uci);
    node = node?.moves.find((move) => move.uci === uci)?.then;
  }
  const us = pos.turn;
  const king = (): Won => ({ role: 'king', square: pos.board.kingOf(opposite(us))! });
  // Where each of their pieces stood after the mistake, by where it stands now, so a piece taken after it moved is named by where the trap found it.
  const origin = new Map<Square, Square>(
    [...pos.board[opposite(us)]].map((square) => [square, square]),
  );
  let best: Won | undefined;
  for (let uci: Uci | undefined = member.answer; uci; uci = node?.moves[0]?.uci) {
    const move = parseUci(uci);
    if (!move || !('from' in move)) break;
    const ours = pos.turn === us;
    const played = playMove(pos, uci);
    if (!played) break;
    if (ours && played.captured) {
      // The taken piece's square: the landing square, or the pawn behind it en passant.
      const at = origin.has(move.to) ? move.to : move.to + (us === 'white' ? -8 : 8);
      const role = played.captured;
      if (!best || value(role) > value(best.role)) best = { role, square: origin.get(at) ?? at };
      origin.delete(at);
    } else if (!ours) {
      origin.set(move.to, origin.get(move.from) ?? move.from);
      origin.delete(move.from);
    }
    node = node?.moves.find((next) => next.uci === uci)?.then;
    if (pos.isCheckmate()) return king();
  }
  if (node?.end === 'mate') return king();
  return best ?? threatened(pos, us, origin);
}

/**
 * The most valuable piece of theirs that `us` would win next at `pos`, where
 * a line ends with a threat rather than a capture (a pin, a fork), by its
 * square after the mistake (`origin`).
 */
function threatened(pos: Chess, us: Color, origin: ReadonlyMap<Square, Square>): Won | undefined {
  const ours = withTurn(pos, us);
  const won = [...pos.board[opposite(us)].diff(pos.board.king)]
    .filter((square) => exchangeGain(ours, square) > 0)
    .map((square) => ({ role: pos.board.get(square)!.role, square: origin.get(square) ?? square }));
  return won.sort((a, b) => value(b.role) - value(a.role))[0];
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
