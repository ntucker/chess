/**
 * Stockfish as the app runs it (the same build), in Node, for the engine
 * check (./engineCheck), with a smaller search than the app's (`CHECK_SEARCH`),
 * and for the opponent check (./coverOpponent) and the opportunity finder's
 * host (./finderHost.ts), with the app's own, on one engine or several.
 * Each position's analysis is kept in a committed answers file, so a rerun
 * searches only new positions and books the moves the last import did.
 */
import {
  type AnalysisLine,
  type Evaluation,
  type FinalAnalysis,
  finalAnalysis,
  isFinal,
  settledAnalysis,
  type Watcher,
} from '@/evaluation/evaluation';
import { type Connection, createUciEngine, type SearchBudget } from '@/stockfish/engine';
import { type NodeEngine, sendTo, startNodeEngine } from '@/stockfish/node';

import type { Evaluate } from './engineCheck';
import { answersFile } from './jsonLines';

/**
 * The engine check's search: the best move, from 100,000 positions (about
 * depth 14 to 16). A lesson checks about 15,000 positions, which would take
 * about 14 hours at the app's search (`APP_SEARCH`); the check only needs to
 * tell a mistake from a sound move. Each cached row names the search that
 * filled it (`searchName`), and rows from another search are searched again.
 * (Rows from before rows named theirs also stopped at 1.5 s, which at about
 * 0.3 s a search hardly ever mattered; they carry this search's name.)
 */
const CHECK_SEARCH: SearchBudget = { ranks: 1, nodes: 100_000 };

/** How a cache row names the search that filled it, as `1x100000`. */
const searchName = ({ ranks, nodes }: SearchBudget) => `${ranks}x${nodes}`;

/** How many times one engine may stop (crash, or never answer) before the import gives up. */
const MAX_RESTARTS = 5;

/** Stockfish in Node on `engines` engines (`nodeStockfish`), with one answers file. */
export interface NodeStockfish {
  evaluate: Evaluate;
  /** Rewrites the answers file with only the positions this run evaluated. */
  saveUsed: () => void;
  stop: () => void;
  /** Watches a position on the next free engine, for a search the answers file doesn't keep. */
  watch: PoolWatch;
}

/**
 * Starts `engines` engines (each single-threaded, so up to one per core),
 * searching with `search`, and keeps their answers in `cacheFile`. Each
 * search waits for the next free engine, first asked first served, and a
 * position asked for while it is being searched waits for that search. An
 * engine that crashes or stops answering is replaced; a position that stops
 * `TRIES` engines (src/stockfish/engine.ts) rejects its search, and an engine
 * that can't be started, or stops more than `MAX_RESTARTS` times, ends the
 * import.
 */
export async function nodeStockfish(
  cacheFile: string,
  search: SearchBudget = CHECK_SEARCH,
  engines = 1,
): Promise<NodeStockfish> {
  if (!Number.isInteger(engines) || engines < 1) throw new Error(`Not an engine count: ${engines}`);
  const pool = enginePool(
    await Promise.all(Array.from({ length: engines }, () => startEngine(search))),
  );

  const checkSearch = searchName(search);
  // Rows from another search are searched again, and left out when the file is rewritten.
  const cache = answersFile<CacheRow | RankedRow>(
    cacheFile,
    (row) => row.key,
    (row) => row.search === checkSearch,
  );
  const searching = new Map<string, Promise<FinalAnalysis>>();
  let searched = 0;
  const searchAndKeep = async (line: readonly string[], key: string) => {
    const analysis = await finalAnalysis((watcher) => pool.watch(line, watcher));
    const [{ uci, evaluation }] = analysis.lines;
    cache.add({
      key,
      search: checkSearch,
      evaluation: { ...evaluation, ...(uci && { best: uci }) },
      // A search ranking several moves keeps them all; the engine check's keeps only its best.
      ...(search.ranks > 1 && { lines: analysis.lines, depth: analysis.depth }),
    });
    if (++searched % 100 === 0) console.log(`engine check: ${searched} positions searched`);
    return analysis;
  };
  const evaluate: Evaluate = async (line, key) => {
    const known = cache.get(key);
    if (known) {
      if ('lines' in known) return { lines: known.lines, depth: known.depth, final: true };
      const { best, ...evaluation } = known.evaluation;
      return settledAnalysis(evaluation, best);
    }
    let running = searching.get(key);
    if (!running) {
      running = searchAndKeep(line, key).finally(() => searching.delete(key));
      searching.set(key, running);
    }
    return running;
  };
  return { evaluate, saveUsed: cache.saveUsed, stop: pool.stop, watch: pool.watch };
}

/**
 * Watches the position after `line` as `UciEngine.watch` does, without its
 * options: which position goes first is the pool's queue, not the engine's.
 */
type PoolWatch = (line: readonly string[], watcher: Watcher) => () => void;

/** One engine: its watch (its own `UciEngine`, not the app's `liteStockfish`, so engines search side by side), and what stops it. */
export interface PoolEngine {
  readonly watch: PoolWatch;
  readonly stop: () => void;
}

/** Starts an engine that searches with `search`, replacing it when it crashes or stops answering. */
async function startEngine(search: SearchBudget): Promise<PoolEngine> {
  const stockfish = createUciEngine('Stockfish', search);
  let engine: NodeEngine | undefined;
  let connection: Connection | undefined;
  let restarts = 0;
  // Searches wait for the next engine, so a restart that can't happen would hang the import.
  const restart = () => {
    if (++restarts > MAX_RESTARTS) giveUp(`Stockfish stopped ${restarts} times`);
    else connect().catch(giveUp);
  };
  const connect = async () => {
    engine?.terminate?.();
    const started = await startNodeEngine();
    engine = started;
    connection = stockfish.attach(sendTo(started), {
      ready() {},
      failed: restart,
    });
    const attached = connection;
    started.listener = (line) => attached.receive(line);
  };
  await connect();
  return {
    watch: (line, watcher) => stockfish.watch(line, watcher),
    stop() {
      connection?.detach();
      engine?.terminate?.();
    },
  };
}

/**
 * `engines` as one: each watch waits for the next free engine, first come
 * first served, and holds it until its analysis is final, it fails, or it is
 * stopped.
 */
export function enginePool(engines: readonly PoolEngine[]) {
  const free = [...engines];
  const waiting: ((engine: PoolEngine) => void)[] = [];
  const release = (engine: PoolEngine) => {
    const next = waiting.shift();
    if (next) next(engine);
    else free.push(engine);
  };
  const watch: PoolWatch = (line, watcher) => {
    let held: PoolEngine | undefined;
    let unwatch: (() => void) | undefined;
    const done = () => {
      if (held) release(held);
      held = undefined;
    };
    const start = (engine: PoolEngine) => {
      held = engine;
      unwatch = engine.watch(line, {
        update(analysis) {
          if (isFinal(analysis)) done();
          watcher.update(analysis);
        },
        fail(error) {
          done();
          watcher.fail(error);
        },
      });
    };
    const engine = free.shift();
    if (engine) start(engine);
    else waiting.push(start);
    return () => {
      // Stopped before an engine was free: it leaves the queue.
      const queued = waiting.indexOf(start);
      if (queued >= 0) waiting.splice(queued, 1);
      unwatch?.();
      done();
    };
  };
  return { watch, stop: () => engines.forEach((engine) => engine.stop()) };
}

/** A cached analysis, as the cache file holds it: its first line. */
interface CacheRow {
  readonly key: string;
  /** The search that filled it (`searchName`). */
  readonly search: string;
  readonly evaluation: Evaluation & { readonly best?: string };
}

/** A search ranking several moves keeps every one, best first, and how deep it looked. */
interface RankedRow extends CacheRow {
  readonly lines: readonly AnalysisLine[];
  readonly depth: number;
}

function giveUp(error: unknown): never {
  console.error(error);
  process.exit(1);
}
