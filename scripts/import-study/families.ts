/**
 * The trap family report (piece A1 of docs/plans/trap-families.md): every
 * answered mistake on a lesson's set-up trees, grouped by trap (`familiesOf`),
 * with a link to each board in the live app. Usage: `USAGE` below.
 *
 * `--from` finds set-ups as `yarn setups` does, sharing its answer stores
 * under .cache/answers/, then counts each set-up's tree's games as the
 * importer does (`setupLines`). That count asks lichess about positions the
 * search never asked about (London 6.Qa4: hundreds), so even after `yarn
 * setups` it waits on the explorer's rate limit.
 */
import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';

import { percent } from '@/analysis/quality';
import { siteUrl } from '@/files/basePath';
import { type Color, COLORS, parseMoves, playMove, readPositionKey } from '@/game/replay';
import { type Lesson, type PositionKey, ratingBandIndex, type Uci } from '@/lesson/lesson';
import { bandLines } from '@/lesson/opportunityGuide';
import { RATING_GROUPS } from '@/lichess/explorer';
import {
  answerGroups,
  familiesOf,
  familyId,
  lessonSetupLines,
  type SetupLines,
  type TrapMember,
} from '@/opportunity/families';
import { findSetups } from '@/opportunity/setups';
import { walkTo } from '@/opportunity/walk';
import { positionHref } from '@/review/address';

import { numberedAfter, readCommand, runScript, UsageError, write } from './cli';
import { startOf } from './engineCheck';
import { FIND_BAND, positionHost, settleFind } from './finderHost';
import { setupLines } from './guideSetups';
import { lessonFile } from './paths';
import { readLessonFile } from './register';

const USAGE =
  'Usage: yarn families <lesson> [--band 1400] [--examples 3] [--json] [--out report.md]\n' +
  '       yarn families --from "<moves>" --side white|black [--band 1400] [--engines 4] [--examples 3] [--json] [--out report.md]';

/** Where the report's set-ups come from: their trees, from `start`, and the side they are for. */
interface Source {
  readonly title: string;
  readonly side: Color;
  readonly start: Chess;
  readonly trees: readonly SetupLines[];
}

async function main() {
  const {
    names: [lessonId],
    flags: { from, side, engines, band = FIND_BAND, examples = 3, json, out },
  } = readCommand({
    usage: USAGE,
    names: 1,
    flags: {
      from: 'text',
      side: COLORS,
      band: RATING_GROUPS,
      engines: 'count',
      examples: 'number',
      json: 'nothing',
      out: 'text',
    },
  });
  const report = familyReport(await sourceAsked(), examples);
  write(json ? JSON.stringify(report, null, 2) : markdown(report), out);

  /** A lesson's set-ups, or those `--from` some moves for `--side`: the flags of one don't go with the other. */
  async function sourceAsked(): Promise<Source> {
    if (lessonId && from === undefined && !side && !engines)
      return lessonSource(readLessonFile(lessonFile(lessonId)), band);
    if (!lessonId && from !== undefined && side) return movesSource(from, side, band, engines);
    throw new UsageError(USAGE);
  }
}

function lessonSource(lesson: Lesson, rating: number): Source {
  const band = ratingBandIndex(lesson.popularity?.ratingBands ?? [], rating);
  const trees = lessonSetupLines(lesson, band);
  return {
    title: `${lesson.title} (${lesson.side}), lichess ${lesson.popularity?.ratingBands[band] ?? rating} band`,
    side: lesson.side,
    start: startOf(lesson),
    trees,
  };
}

/** The set-ups `yarn setups --from <moves> --side <side>` finds, each tree as a lesson would store it in one band. */
async function movesSource(
  moves: string,
  side: Color,
  band: number,
  engines?: number,
): Promise<Source> {
  const start = Chess.default();
  const line = parseMoves(moves, start);
  const host = await positionHost({ from: 'lichess', band }, engines);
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
    };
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

/** A family as the report shows it: its name, how many positions, and a few boards. */
interface ReportGroup {
  readonly name: string;
  readonly positions: number;
  readonly examples: readonly Example[];
}

/** What the report says (`--json` writes it as it is). */
interface FamilyReport {
  readonly title: string;
  readonly setups: number;
  /** Answered mistakes, once per position. */
  readonly mistakes: number;
  /** Mistakes in no family: their answers aim at nothing (`trapKey`). */
  readonly aimless: number;
  /** The families spanning two or more positions, largest first, and how many mistakes they hold. */
  readonly families: readonly ReportGroup[];
  readonly inFamilies: number;
}

function familyReport(source: Source, examples: number): FamilyReport {
  const { trees } = source;
  const lines = new Map(trees.map(({ setup, line }) => [setup, line]));
  const groups = answerGroups(trees);
  const families = familiesOf(groups);
  const shared = families.filter(({ members }) => members.length > 1);
  const mistakes = positions(groups);
  return {
    title: source.title,
    setups: trees.length,
    mistakes,
    aimless: mistakes - positions(families),
    families: shared.map(({ key, members }) => ({
      name: familyId(key),
      positions: members.length,
      examples: boards(source, lines, members, examples),
    })),
    inFamilies: positions(shared),
  };
}

/** The positions `holders` hold, each once though it holds two answers. */
const positions = (holders: readonly { members: readonly TrapMember[] }[]) =>
  new Set(holders.flatMap(({ members }) => members.map(({ key }) => key))).size;

/** `part` of `whole` as a percentage, none of nothing. */
const share = (part: number, whole: number) => (whole ? percent(part / whole) : '0%');

function markdown(report: FamilyReport): string {
  const links = ({ examples }: ReportGroup) =>
    examples.map(({ label, href }) => `[${label}](${href})`).join(', ');
  return [
    `# Trap families: ${report.title}`,
    '',
    `${report.setups} set-ups. ${report.mistakes} answered mistakes, counted once per position. ${report.aimless} of them aim at nothing, so are in no family. ${report.inFamilies} (${share(report.inFamilies, report.mistakes)}) are in the ${report.families.length} families that span two or more positions.`,
    '',
    "Key: the side, the punishing move (`x` wins what it takes, `+` check, `#` mate), its targets, and after `+` our pieces it needs, each a piece on its square (P pawn, N knight, B bishop, R rook, Q queen, K king). Each link opens the board before the mistake; step forward for the mistake, then the answer. Members are listed the likeliest reached first (by the opponent's moves only).",
    '',
    '| Family | Positions | Boards |',
    '| --- | --- | --- |',
    ...report.families.map(
      (family) => `| ${family.name} | ${family.positions} | ${links(family)} |`,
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

runScript(main);
