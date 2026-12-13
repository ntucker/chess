/**
 * The answers every lesson's import shares: what the lichess explorer and
 * Stockfish answered, keyed by the question (a band and position, a
 * position), so a question one lesson asked is never asked again for another.
 *
 * A store is a directory named for its kind and settings
 * (`answers/store/explorer/<speeds>/`, `search/<build>-<ranks>x<nodes>/`,
 * `sketch/<build>-d<depth>/`): an answer under other settings is another
 * question, so a settings change starts a new directory, and pruning a
 * cache is deleting an old one. It holds key-sorted shards (`0.jsonl` to
 * `f.jsonl`, by the key's hash) that `compactStore` writes, and the run files
 * imports append to (`run-<time>-<random>.jsonl`, one per run and store, so
 * runs on two branches never touch one file). A line is `[key, at, value]`,
 * `at` the UTC time of the answer (just the date on lichess answers fetched
 * before times were kept).
 *
 * One question answered twice (by two runs, or two lessons' files when they
 * were merged) keeps the answer its `Keep` names, the same whatever order the
 * files are read in.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { appendLine, readLines, writeLines } from './jsonLines';

/**
 * Which answer to one question stands. Lichess's counts are records of a
 * moment: the `newest` stands. Stockfish's searches are caches of a
 * computation: the `first` stands, so a lesson built on it rebuilds the same.
 * Either way an import uses the answer it finds, whatever its age; only
 * asking again on purpose replaces a record.
 */
export type Keep = 'newest' | 'first';

/** An answer and when it was given (ISO 8601, UTC). */
export interface Stored<V> {
  readonly at: string;
  readonly value: V;
}

export interface AnswerStore<V> {
  get(key: string): Stored<V> | undefined;
  /**
   * Keeps `value`, given `at` (default: now), appending it to this run's file
   * at once so a stopped run keeps it. Under `first` a known question keeps
   * its answer and nothing is written. Returns the answer that stands.
   */
  add(key: string, value: V, at?: string): Stored<V>;
}

/** A run file grows only to this size before the run starts another (GitHub refuses files over 100 MB). */
const RUN_FILE_BYTES = 50_000_000;

/** The shard a compacted store keeps `key` in: one of 16, by the first hex digit of its hash. */
const shardOf = (key: string) => createHash('sha1').update(key).digest('hex')[0];

/** A line's key and time, read without parsing the value (keys and times hold no quote). */
function head(line: string): { key: string; at: string } {
  const keyEnd = line.indexOf('","', 2);
  const atEnd = line.indexOf('",', keyEnd + 3);
  if (!line.startsWith('["') || keyEnd < 0 || atEnd < 0)
    throw new Error(`Not an answer store line: ${line.slice(0, 80)}`);
  return { key: line.slice(2, keyEnd), at: line.slice(keyEnd + 3, atEnd) };
}

/**
 * Whether `line` stands over `held`, two answers to one question. Ties in
 * time go by the line's text, so the same answer stands whichever is read first.
 */
function standsOver(keep: Keep, line: string, held: string): boolean {
  const [at, heldAt] = [head(line).at, head(held).at];
  if (at !== heldAt) return keep === 'newest' ? at > heldAt : at < heldAt;
  return keep === 'newest' ? line > held : line < held;
}

/** The lines standing in `dir`'s files, by key. */
function standingLines(dir: string, keep: Keep): Map<string, string> {
  const lines = new Map<string, string>();
  for (const file of storeFiles(dir))
    for (const line of readLines(join(dir, file))) {
      const { key } = head(line);
      const held = lines.get(key);
      if (held === undefined || standsOver(keep, line, held)) lines.set(key, line);
    }
  return lines;
}

const storeFiles = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith('.jsonl'))
        .sort()
    : [];

const isRunFile = (file: string) => file.startsWith('run-');

/** The store in `dir`, read afresh from its files; an import wants the process's own (`answerStore`). */
export function openAnswerStore<V>(dir: string, keep: Keep): AnswerStore<V> {
  // Lines stay unparsed until asked for: a lesson reads a small part of the store.
  const lines = standingLines(dir, keep);
  const parsed = new Map<string, Stored<V>>();
  let runFile: string | undefined;
  let runBytes = 0;
  const append = (line: string) => {
    if (!runFile || runBytes > RUN_FILE_BYTES) {
      const time = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
      runFile = join(dir, `run-${time}-${randomBytes(3).toString('hex')}.jsonl`);
      runBytes = 0;
    }
    appendLine(runFile, line);
    runBytes += line.length + 1;
  };
  const get = (key: string): Stored<V> | undefined => {
    const known = parsed.get(key);
    if (known) return known;
    const line = lines.get(key);
    if (line === undefined) return undefined;
    const [, at, value] = JSON.parse(line) as [string, string, V];
    const stored = { at, value };
    parsed.set(key, stored);
    return stored;
  };
  return {
    get,
    add(key, value, at = new Date().toISOString()) {
      if (/["\\]/.test(key)) throw new Error(`An answer store key holds no quote: ${key}`);
      const held = lines.get(key);
      const line = storeLine(key, at, value);
      if (held !== undefined && !standsOver(keep, line, held)) return get(key)!;
      lines.set(key, line);
      parsed.set(key, { at, value });
      append(line);
      return { at, value };
    },
  };
}

/**
 * The kinds of question, each with the answer that stands (`Keep`): the
 * explorer's counts, Stockfish's searches to a node budget (the engine
 * check's, the app's), and its sketches to a depth (the finder's).
 */
export const STORE_KINDS = { explorer: 'newest', search: 'first', sketch: 'first' } as const;
export type StoreKind = keyof typeof STORE_KINDS;

/** Where the committed stores live. A run with no lesson to rebuild keeps its own under .cache (git ignores it). */
export const STORE_ROOT = join(__dirname, 'answers/store');

/** The directory of the store of `kind` asked under `settings`. */
export const storeDir = (kind: StoreKind, settings: string, root = STORE_ROOT) =>
  join(root, kind, settings);

/** How a store file writes `value`, the answer to `key` given `at`. */
export const storeLine = (key: string, at: string, value: unknown) =>
  JSON.stringify([key, at, value]);

const opened = new Map<string, AnswerStore<unknown>>();

/**
 * The store of `kind` asked under `settings`, under `root`, one per process:
 * every step asking that question shares its answers and its run file.
 */
export function answerStore<V>(
  kind: StoreKind,
  settings: string,
  root = STORE_ROOT,
): AnswerStore<V> {
  const dir = storeDir(kind, settings, root);
  let store = opened.get(dir);
  if (!store) {
    store = openAnswerStore<unknown>(dir, STORE_KINDS[kind]);
    opened.set(dir, store);
  }
  return store as AnswerStore<V>;
}

/**
 * Folds `dir`'s run files into its shards: every standing answer, sorted by
 * key, and nothing else (a store without run files is left as it is). Run it while no import runs: an import that opened
 * the store before would go on appending to a run file this deletes.
 */
export function compactStore(dir: string, keep: Keep): { answers: number; runFiles: number } {
  const files = storeFiles(dir);
  const runFiles = files.filter(isRunFile).length;
  if (!runFiles) return { answers: 0, runFiles };
  // Key-sorted, so a compaction after a run changes only the lines it added.
  const standing = [...standingLines(dir, keep)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const shards = Map.groupBy(standing, ([key]) => `${shardOf(key)}.jsonl`);
  for (const [shard, held] of shards)
    writeLines(
      join(dir, shard),
      held.map(([, line]) => line),
    );
  for (const file of files) if (!shards.has(file)) rmSync(join(dir, file));
  return { answers: standing.length, runFiles };
}

/** Compacts every store under `root` (`compactStore`), logging each. */
export function compactStores(root = STORE_ROOT): void {
  for (const kind of Object.keys(STORE_KINDS) as StoreKind[]) {
    const kindDir = join(root, kind);
    if (!existsSync(kindDir)) continue;
    for (const settings of readdirSync(kindDir)) {
      const { answers, runFiles } = compactStore(join(kindDir, settings), STORE_KINDS[kind]);
      console.log(`${kind}/${settings}: ${answers} answers, ${runFiles} run files folded in`);
    }
  }
}
