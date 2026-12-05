/**
 * The trap family report (piece A1 of docs/plans/trap-families.md): every
 * answered mistake on a lesson's set-up trees, grouped by the move that
 * punishes it (`familiesOf`), with a link to each board in the live app.
 * Two checks the plan asks for come after: the quiet punishing moves a pawn
 * capture still splits (Qe5 and QxPe5), and the same mistakes grouped instead by our pieces
 * before the mistake and what the trap wins (`partsKey`), an exploratory
 * key the plan's decision 1 weighs. Usage: `USAGE` below.
 *
 * `--from` finds set-ups as `yarn setups` does, sharing its answers in
 * .cache/opportunities/, then counts each set-up's tree's games as the
 * importer does (`setupLines`). That count asks lichess about positions the
 * search never asked about (London 6.Qa4: hundreds), so even after `yarn
 * setups` it waits on the explorer's rate limit.
 */
import { join } from 'node:path';

import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';

import { percent } from '@/analysis/quality';
import { siteUrl } from '@/files/basePath';
import { type Color, COLORS, parseMoves, playMove, readPositionKey } from '@/game/replay';
import { type Lesson, type PositionKey, ratingBandIndex, type Uci } from '@/lesson/lesson';
import { bandLines } from '@/lesson/opportunityGuide';
import {
  familiesOf,
  familyId,
  lessonSetupLines,
  type SetupLines,
  type TrapFamily,
  type TrapMember,
  trapName,
} from '@/opportunity/families';
import { findSetups } from '@/opportunity/setups';
import { walkTo } from '@/opportunity/walk';
import { positionHref } from '@/review/address';

import { args, flag, numberedAfter, write } from './cli';
import { startOf } from './engineCheck';
import { FIND_BAND, positionHost, settleFind } from './finderHost';
import { setupLines } from './guideSetups';
import { readLessonFile } from './register';
import { partsKey } from './trapParts';

const USAGE =
  'Usage: yarn families <lesson> [--band 1400] [--examples 3] [--json] [--out report.md]\n' +
  '       yarn families --from "<moves>" --side white|black [--band 1400] [--engines 4] [--examples 3] [--json] [--out report.md]';

const ROOT = join(__dirname, '../..');

/** Where the report's set-ups come from: their trees, from `start`, and the side they are for. */
interface Source {
  readonly title: string;
  readonly side: Color;
  readonly start: Chess;
  readonly trees: readonly SetupLines[];
  readonly families: readonly TrapFamily[];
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
  const trees = lessonSetupLines(lesson, band);
  return {
    title: `${lesson.title} (${lesson.side}), lichess ${lesson.popularity?.ratingBands[band] ?? rating} band`,
    side: lesson.side,
    start: startOf(lesson),
    trees,
    families: familiesOf(trees),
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
    for (const setup of setups) {
      const into = [...line, ...setup.line];
      const entered = walkTo(fen, into)!;
      const { lines } = await setupLines(entered, [setup], host.answers, [host], [0], () => {});
      // The tree counts one band's games (the host's), at index 0.
      if (lines)
        trees.push({
          setup: entered.key,
          line: into,
          lines: bandLines(lines, 0),
          reach: setup.reach,
        });
    }
    return {
      title: `${side} after ${numberedAfter(start, [], line)}, lichess ${band} band`,
      side,
      start,
      trees,
      families: familiesOf(trees),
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
}

/** A group by our set-up's pieces: a `ReportGroup` and the punishing moves it holds. */
interface PartsGroup extends ReportGroup {
  readonly answers: readonly string[];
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
  /** Pairs of families one pawn capture on the landing square splits (Qe5 and QxPe5), largest first. */
  readonly pawnPairs: readonly (readonly [ReportGroup, ReportGroup])[];
  readonly parts: PartsReport;
}

/** The mistakes grouped by our set-up's pieces (`partsKey`). */
interface PartsReport {
  /** The groups spanning two or more positions, largest first, and how many mistakes they hold. */
  readonly groups: readonly PartsGroup[];
  readonly inGroups: number;
  /** Mistakes without a key: their line wins nothing, or none of our pieces bear on what it wins. */
  readonly unknown: number;
  /** How many groups a family of two or more positions falls into, on average. */
  readonly spread: number;
}

function familyReport(source: Source, examples: number): FamilyReport {
  const { families, trees } = source;
  const lines = new Map(trees.map(({ setup, line }) => [setup, line]));
  const group = (name: string, members: readonly TrapMember[]): ReportGroup => ({
    name,
    positions: members.length,
    examples: boards(source, lines, members, examples),
  });
  const reports = new Map<TrapFamily, ReportGroup>();
  const named = (family: TrapFamily) => {
    const report = reports.get(family) ?? group(familyId(family.key), family.members);
    reports.set(family, report);
    return report;
  };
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
      ? `${report.pawnPairs.length} quiet punishing moves come both with and without taking a pawn on the landing square (a check or a mate counts as one family either way), holding ${sum(report.pawnPairs.map(pairSize))} positions between them. Merging each pair, the largest first: ${report.pawnPairs
          .slice(0, 12)
          .map(
            ([quiet, pawn]) =>
              `${quiet.name} (${quiet.positions}) + ${pawn.name} (${pawn.positions})`,
          )
          .join(', ')}.`
      : 'No quiet punishing move comes both with and without taking a pawn.',
    '',
    "## By our set-up's pieces",
    '',
    `Key: what the trap wins (the king where it mates, else the most valuable piece our moves take on the answer's line, following the opponent's likeliest replies, else the most valuable piece we would win next where the line stops) and our pieces, not pawns, aimed at it before the mistake: attacking its square (for a king, its square or one beside it), through one piece, or attacking a piece of theirs that guards it. Example: "N c6 ← BQ" is a knight on c6 that a bishop and the queen bear on.`,
    '',
    `${parts.groups.length} groups span two or more positions and hold ${parts.inGroups} of ${report.mistakes} mistakes (${share(parts.inGroups, report.mistakes)}); ${parts.groups.filter(({ answers }) => answers.length > 1).length} of them mix two or more punishing moves. ${parts.unknown} mistakes have no key: their line wins nothing, or none of our pieces bear on what it wins. A family of two or more positions falls into ${parts.spread.toFixed(1)} groups on average.`,
    '',
    '| Wins ← our pieces | Positions | Punishing moves | Boards |',
    '| --- | --- | --- | --- |',
    ...parts.groups
      .slice(0, 40)
      .map(
        (group) =>
          `| ${group.name} | ${group.positions} | ${group.answers.join(' ')} | ${links(group)} |`,
      ),
    '',
  ].join('\n');
}

/**
 * The boards of the first `count` of `members` whose board before the
 * mistake differs, each with its link in the live app (`lines` holds the
 * moves into each set-up): the mistake and the answer are there to step
 * through.
 */
function boards(
  source: Source,
  lines: ReadonlyMap<PositionKey, readonly Uci[]>,
  members: readonly TrapMember[],
  count: number,
): Example[] {
  const shown = new Set<string>();
  const examples: Example[] = [];
  for (const member of members) {
    if (examples.length >= count) break;
    const before = readPositionKey(member.setup)!;
    for (const uci of member.moves.slice(0, -1)) playMove(before, uci);
    const fen = makeFen(before.toSetup());
    if (shown.has(fen)) continue;
    shown.add(fen);
    const into = [...lines.get(member.setup)!, ...member.moves];
    examples.push({
      label: numberedAfter(source.start, into.slice(0, -1), [into.at(-1)!, member.answer]),
      href: siteUrl(positionHref([...into, member.answer], into.length - 1, source.side)),
      fen,
      mistake: into.at(-1)!,
      answer: member.answer,
    });
  }
  return examples;
}

/**
 * The families whose keys differ only in taking a pawn on the landing
 * square (Qe5 and QxPe5; a check or a mate never does), as pairs (without,
 * with), the most positions first.
 */
function pawnPairs(families: readonly TrapFamily[]): (readonly [TrapFamily, TrapFamily])[] {
  const quiet = new Map(
    families.filter(({ key }) => !key.takes).map((family) => [familyId(family.key), family]),
  );
  const size = ([a, b]: readonly [TrapFamily, TrapFamily]) => a.members.length + b.members.length;
  return families
    .flatMap((family) => {
      const other =
        family.key.takes === 'pawn' && quiet.get(familyId({ ...family.key, takes: undefined }));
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
  const trees = new Map(source.trees.map((tree) => [tree.setup, tree]));
  const groups = new Map<string, { members: TrapMember[]; answers: Set<string> }>();
  // How many groups each family of two or more positions falls into.
  const spread: number[] = [];
  let unknown = 0;
  for (const family of source.families) {
    const keys = new Set<string>();
    for (const member of family.members) {
      const key = partsKey(trees.get(member.setup)!, member);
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

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
