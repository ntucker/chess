/**
 * Moves the per-lesson answers files the shared stores replaced
 * (answers/<lesson>-explorer.jsonl, -opportunities-explorer, -stockfish,
 * -traps, -opportunities-full, -opportunities-sketch, and the opponent
 * check's) into the stores (./answerStore.ts), then deletes them:
 *
 *   yarn tsx scripts/import-study/migrateAnswers.ts [--keep-files] [--report <file>]
 *
 * Two files answering one question keep the answer the store's kind keeps:
 * the newest lichess count, by the date it was fetched, and the first
 * search, by when its file was last committed (searches never kept a time).
 * Searches are filed under the engine build pinned now, since their files
 * never named one: run it before any Stockfish upgrade.
 * So a lesson whose own file lost an answer may rebuild otherwise: the run
 * lists, per file, how many of its answers lost to another file's that says
 * something else (and, with --report, writes them as JSON). Running it again
 * folds in whatever legacy files a merge brought back.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type AnalysisLine, type Evaluation, SKETCH_DEPTH } from '@/evaluation/evaluation';
import type { LichessCounts } from '@/lichess/explorer';

import {
  compactStores,
  openAnswerStore,
  STORE_KINDS,
  STORE_ROOT,
  storeDir,
  storeLine,
  type StoreKind,
} from './answerStore';
import { readCommand, runScript } from './cli';
import { readJsonLines, writeLines } from './jsonLines';
import { EXPLORER_SETTINGS } from './popularity';
import { searchSettings, SKETCH_SETTINGS, sketchId } from './stockfish';

const ANSWERS = join(STORE_ROOT, '..');

/** The command that runs this file. */
const MIGRATE = 'yarn tsx scripts/import-study/migrateAnswers.ts';

/** An answer from a legacy file, as a store keeps it. */
interface Moved {
  readonly kind: StoreKind;
  readonly settings: string;
  readonly key: string;
  readonly at: string;
  readonly value: unknown;
}

type ExplorerRow = readonly [id: string, counts: LichessCounts, date: string, total?: number];

interface SearchRow {
  readonly key: string;
  /** The search, as `3x2000000`. */
  readonly search: string;
  readonly evaluation: Evaluation & { readonly best?: string };
  readonly lines?: readonly AnalysisLine[];
  readonly depth?: number;
}

interface SketchRow {
  readonly key: string;
  readonly lines: readonly AnalysisLine[];
  readonly depth: number;
  /** Absent on rows from before it was kept: final when they stop short of `SKETCH_DEPTH`. */
  readonly final?: boolean;
  readonly ranks?: number;
}

// A row from before totals were kept is left out: the explorer asks it again anyway.
const explorerAnswer = ([key, counts, date, total]: ExplorerRow): Moved | undefined =>
  total === undefined
    ? undefined
    : { kind: 'explorer', settings: EXPLORER_SETTINGS, key, at: date, value: { counts, total } };

const searchAnswer = ({ key, search, ...value }: SearchRow, at: string): Moved => {
  const [ranks, nodes] = search.split('x').map(Number);
  return { kind: 'search', settings: searchSettings({ ranks, nodes }), key, at, value };
};

const sketchAnswer = ({ key, ranks, lines, depth, final }: SketchRow, at: string): Moved => ({
  kind: 'sketch',
  settings: SKETCH_SETTINGS,
  key: sketchId(key, ranks),
  at,
  value: { lines, depth, final: final ?? depth < SKETCH_DEPTH },
});

/**
 * Each legacy file's ending and how a row of it becomes a store's answer, given
 * when its file was last committed, or nothing for a row no store keeps.
 * Lichess's rows carry their own date.
 */
const LEGACY: readonly [
  ending: string,
  answer: (row: never, committed: string) => Moved | undefined,
][] = [
  ['-explorer.jsonl', explorerAnswer],
  ['-opportunities-sketch.jsonl', sketchAnswer],
  ['-stockfish.jsonl', searchAnswer],
  ['-traps.jsonl', searchAnswer],
  ['-opportunities-full.jsonl', searchAnswer],
];

export const legacyAnswer = (file: string) => LEGACY.find(([ending]) => file.endsWith(ending))?.[1];

/** The legacy answers files left in answers/, sorted. */
const legacyFiles = () =>
  readdirSync(ANSWERS)
    .filter((file) => legacyAnswer(file))
    .sort();

/** Throws while a legacy answers file is left: an import beside one would ask its questions again. */
export function refuseLegacyFiles(): void {
  const left = legacyFiles();
  if (left.length)
    throw new Error(
      `${left.length} answers files predate the shared store (${left[0]}): run \`${MIGRATE}\` first`,
    );
}

const dirOf = ({ kind, settings }: Moved) => storeDir(kind, settings);

/** When `file` was last committed (or, uncommitted, written), as an ISO time. */
function committedAt(file: string): string {
  const committed = execFileSync('git', ['log', '-1', '--format=%cI', '--', file], {
    cwd: ANSWERS,
    encoding: 'utf8',
  }).trim();
  return new Date(committed || statSync(file).mtime).toISOString();
}

/** `file`'s answers as the stores keep them, the last row of a key standing, as the file's reader had it. */
function moved(file: string): Moved[] {
  const answer = legacyAnswer(file)!;
  const path = join(ANSWERS, file);
  const committed = committedAt(path);
  // By store and key: one file can hold a position's answers under two budgets.
  const answers = new Map<string, Moved>();
  for (const row of readJsonLines(path)) {
    const one = answer(row as never, committed);
    if (one) answers.set(`${dirOf(one)} ${one.key}`, one);
  }
  return [...answers.values()];
}

async function main() {
  const { flags } = readCommand({
    usage: `Usage: ${MIGRATE} [--keep-files] [--report <file>]`,
    names: 0,
    flags: { 'keep-files': 'nothing', report: 'text' },
  });
  const files = legacyFiles();
  const byFile = new Map(files.map((file) => [file, moved(file)]));

  // Each file's answers go into a run file of their own, written whole, so a rerun rewrites it.
  for (const [file, answers] of byFile)
    for (const [dir, held] of Map.groupBy(answers, dirOf))
      writeLines(
        join(dir, `run-migrated-${file}`),
        held.map(({ key, at, value }) => storeLine(key, at, value)),
      );
  compactStores();

  // Which files lost answers to another file's.
  const stores = new Map<string, ReturnType<typeof openAnswerStore>>();
  const standing = (answer: Moved) => {
    const dir = dirOf(answer);
    if (!stores.has(dir)) stores.set(dir, openAnswerStore(dir, STORE_KINDS[answer.kind]));
    return stores.get(dir)!.get(answer.key)!;
  };
  const report: Record<string, { lost: number; dateOnly: number; keys: string[] }> = {};
  for (const [file, answers] of byFile) {
    const entry = { lost: 0, dateOnly: 0, keys: [] as string[] };
    for (const answer of answers) {
      const { at, value } = standing(answer);
      if (JSON.stringify(value) !== JSON.stringify(answer.value)) {
        entry.lost++;
        entry.keys.push(answer.key);
      } else if (at !== answer.at) entry.dateOnly++;
    }
    report[file] = entry;
    if (entry.lost || entry.dateOnly)
      console.log(
        `${file}: ${entry.lost} of ${answers.length} answers lost to another file's, ${entry.dateOnly} kept with another file's date`,
      );
  }
  if (flags.report) writeFileSync(flags.report, `${JSON.stringify(report, null, 2)}\n`);
  if (!flags['keep-files']) for (const file of files) rmSync(join(ANSWERS, file));
}

if (require.main === module) runScript(main);
