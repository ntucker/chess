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
import { existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { appendLine, readLines, writeLines } from './jsonLines';
import { ROOT } from './paths';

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
   * Keeps `value`, given `at` (a UTC date or `toISOString` time; default: now), appending it to this run's file
   * at once so a stopped run keeps it. Under `first` a known question keeps
   * its answer and nothing is written. Returns the answer that stands.
   */
  add(key: string, value: V, at?: string): Stored<V>;
}

/** A run file grows only to this size before the run starts another, and a shard may not pass it (GitHub warns at 50 MB and refuses files over 100 MB). */
const FILE_BYTES = 50_000_000;

/** The shard file a compacted store keeps `key` in: one of 16, by the first hex digit of its hash. */
const shardOf = (key: string) => `${createHash('sha1').update(key).digest('hex')[0]}.jsonl`;

const isShard = (file: string) => /^[0-9a-f]\.jsonl$/.test(file);

/** A line's key, read without parsing the rest (keys hold nothing JSON escapes). */
function keyOf(line: string): string {
  const keyEnd = line.indexOf('","', 2);
  if (!line.startsWith('["') || keyEnd < 0 || !line.endsWith(']'))
    throw new Error(`Not an answer store line: ${line.slice(0, 80)}`);
  return line.slice(2, keyEnd);
}

/**
 * Whether `line` stands over `held`, two answers to one question. Their text
 * orders them by time, since both start with the key and then `at` (a bare
 * date's closing quote sorts before a time's `T`), and ties in time by the
 * answer, so the same one stands whichever is read first.
 */
const standsOver = (keep: Keep, line: string, held: string) =>
  keep === 'newest' ? line > held : line < held;

/** An answer's time as `standsOver` can order it: a UTC date, or a time as `toISOString` writes it. */
const AT = /^\d{4}-\d\d-\d\d(T\d\d:\d\d:\d\d\.\d{3}Z)?$/;

/** The lines standing in `dir`'s files (those `which` takes), by key. */
function standingLines(
  dir: string,
  keep: Keep,
  which: (file: string) => boolean = () => true,
): Map<string, string> {
  let failed: string | undefined;
  for (;;) {
    const files = storeFiles(dir).filter(which);
    try {
      const before = identities(dir, files);
      const lines = readStanding(dir, files, keep);
      // A compaction may have folded a file listed here and an import started it
      // again under its name, before or during the read. Until the compaction
      // writes the shard the folded file is listed under another name, so the
      // read is redone if the files or their identities changed.
      const now = storeFiles(dir).filter(which);
      if (now.join() === files.join() && identities(dir, now) === before) return lines;
    } catch (error) {
      // A compaction moved a file listed here, so the listing changes: read it again.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || files.join() === failed)
        throw error;
      failed = files.join();
    }
  }
}

/** Which files `files` name now: a file replaced under its name reads as another. */
const identities = (dir: string, files: readonly string[]) =>
  files.map((file) => statSync(join(dir, file)).ino).join();

function readStanding(dir: string, files: readonly string[], keep: Keep): Map<string, string> {
  const lines = new Map<string, string>();
  for (const file of files) fold(lines, readLines(join(dir, file)), keep);
  return lines;
}

/** Folds `read` into `lines`, by key, each key keeping the line that stands. */
function fold(lines: Map<string, string>, read: readonly string[], keep: Keep): void {
  for (const line of read) {
    const key = keyOf(line);
    const held = lines.get(key);
    if (held === undefined || standsOver(keep, line, held)) lines.set(key, line);
  }
}

/** Tells apart files two processes name at once. */
const randomTag = () => randomBytes(3).toString('hex');

/** A run file `compactStore` is folding in: still read, in case a compaction stopped. */
const FOLDING = '.folding';

const storeFiles = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith('.jsonl') || file.endsWith(FOLDING))
        .sort()
    : [];

const isRunFile = (file: string) => file.startsWith('run-');

/** The store in `dir`, read afresh from its files; an import wants the process's own (`answerStore`). */
export function openAnswerStore<V>(dir: string, keep: Keep): AnswerStore<V> {
  // Run files are read whole, a shard once a key in it is asked about, and a
  // line is parsed once asked for. A lesson's keys still reach every shard, so
  // its import reads the whole store; a run asking a few questions reads little.
  const lines = standingLines(dir, keep, (file) => !isShard(file));
  const shardsRead = new Set<string>();
  const readShardOf = (key: string) => {
    const shard = shardOf(key);
    if (shardsRead.has(shard)) return;
    shardsRead.add(shard);
    // Read once: a compaction replaces a shard whole (`writeLines`) and never
    // removes one, and folds into it only run files, whose lines this store read
    // at open (`standingLines` reads again if one was folded meanwhile) or that
    // runs beside this one wrote, which a store never waits for.
    if (existsSync(join(dir, shard))) fold(lines, readLines(join(dir, shard)), keep);
  };
  const parsed = new Map<string, Stored<V>>();
  let runFile: string | undefined;
  let runBytes = 0;
  const append = (line: string) => {
    if (!runFile || runBytes > FILE_BYTES) {
      const time = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
      runFile = join(dir, `run-${time}-${randomTag()}.jsonl`);
      runBytes = 0;
    }
    appendLine(runFile, line);
    runBytes += Buffer.byteLength(line) + 1;
  };
  const get = (key: string): Stored<V> | undefined => {
    const known = parsed.get(key);
    if (known) return known;
    readShardOf(key);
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
      if (JSON.stringify(key) !== `"${key}"`)
        throw new Error(`An answer store key holds nothing JSON escapes: ${key}`);
      if (!AT.test(at)) throw new Error(`An answer's time is a UTC ISO date or time: ${at}`);
      readShardOf(key);
      const held = lines.get(key);
      const line = storeLine(key, at, value);
      // A cache keeps what this run already used, whatever the clocks say.
      if (held !== undefined && (keep === 'first' || !standsOver(keep, line, held)))
        return get(key)!;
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

/** Where the committed stores live. */
export const STORE_ROOT = join(__dirname, 'answers/store');

/** Where a run with no lesson to rebuild keeps its stores: under .cache, which git ignores. */
export const LOCAL_STORE_ROOT = join(ROOT, '.cache/answers');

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
  // Resolved, so two spellings of one root share one store.
  const dir = resolve(storeDir(kind, settings, root));
  let store = opened.get(dir);
  if (!store) {
    store = openAnswerStore<unknown>(dir, STORE_KINDS[kind]);
    opened.set(dir, store);
  }
  return store as AnswerStore<V>;
}

/**
 * Folds `dir`'s run files into its shards: every standing answer, sorted by
 * key, and nothing else. Every shard is rewritten, which also sorts out
 * shards a union merge joined. An import may run meanwhile: each run file is
 * renamed before it is read, so the import's next answer starts a new run
 * file, and one that grew while it was read stays for the next compaction.
 * Only one compaction may run on a store at a time.
 */
export function compactStore(dir: string, keep: Keep): { answers: number; runFiles: number } {
  // The import may restart a run file under its old name, so each compaction folds under names of its own.
  const tag = randomTag();
  const folded = new Map<string, number>();
  for (const run of storeFiles(dir).filter(isRunFile)) {
    let file = run;
    if (!run.endsWith(FOLDING)) {
      file = `${run}.${tag}${FOLDING}`;
      renameSync(join(dir, run), join(dir, file));
    }
    folded.set(file, statSync(join(dir, file)).size);
  }
  // Key-sorted, so a compaction after a run changes only the lines it added.
  const standing = [...standingLines(dir, keep)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const shards = Map.groupBy(standing, ([key]) => shardOf(key));
  for (const [shard, held] of shards) {
    const bytes = held.reduce((sum, [, line]) => sum + Buffer.byteLength(line) + 1, 0);
    if (bytes > FILE_BYTES)
      throw new Error(
        `${join(dir, shard)} would hold ${bytes} bytes: give \`shardOf\` more shards`,
      );
  }
  for (const [shard, held] of shards)
    writeLines(
      join(dir, shard),
      held.map(([, line]) => line),
    );
  for (const [file, bytes] of folded)
    if (statSync(join(dir, file)).size === bytes) rmSync(join(dir, file));
  return { answers: standing.length, runFiles: folded.size };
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
