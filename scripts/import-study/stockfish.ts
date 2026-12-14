/**
 * Stockfish as the app runs it (the same build), in Node, for the engine
 * check (./engineCheck), with a smaller search than the app's (`CHECK_SEARCH`),
 * and for the opponent check (./coverOpponent) and the opportunity finder's
 * host (./finderHost.ts), with the app's own, on one engine or several.
 * Each position's analysis is kept in the store every lesson shares
 * (./answerStore.ts), so a rerun searches only new positions and books the
 * moves the last import did.
 */
import {
  type Analysis,
  type AnalysisLine,
  type Evaluation,
  type FinalAnalysis,
  finalAnalysis,
  settledAnalysis,
  SKETCH_DEPTH,
} from '@/evaluation/evaluation';
import { type Connection, createUciEngine, type SearchBudget } from '@/engine/uciEngine';
import { engineBuild, type NodeEngine, sendTo, startNodeEngine } from '@/stockfish/node';

import type { Evaluate } from './engineCheck';
import { enginePool, type PoolEngine, type PoolWatch } from './enginePool';
import { answerStore } from './answerStore';
import { shareRunning } from './shareRunning';

/**
 * The engine check's search: the best move, from 100,000 positions (about
 * depth 14 to 16). A lesson checks about 15,000 positions, which would take
 * about 14 hours at the app's search (`APP_SEARCH`); the check only needs to
 * tell a mistake from a sound move.
 */
export const CHECK_SEARCH: SearchBudget = { ranks: 1, nodes: 100_000 };

/**
 * The build every search here runs (`startNodeEngine`'s default): its stores
 * are named for it, since another build can answer otherwise.
 */
const ENGINE_BUILD = engineBuild();

/** One search's answer at a position, as the store keeps it: its first line. */
interface BestAnswer {
  /**
   * The moves the search was given to reach the position (UCI, space-separated),
   * to trace an answer to its move order, since another can answer otherwise
   * (lookups go by the position, the first answer standing); absent on
   * answers from before it was kept.
   */
  readonly line?: string;
  readonly evaluation: Evaluation & { readonly best?: string };
}

/** A search ranking several moves keeps every one, best first, and how deep it looked. */
interface RankedAnswer extends BestAnswer {
  readonly lines: readonly AnalysisLine[];
  readonly depth: number;
}

export type SearchAnswer = BestAnswer | RankedAnswer;

/** The settings a search's answer was found under: the build and the budget, as `stockfish-19.0.1-lite-single-3x2000000`. */
export const searchSettings = ({ ranks, nodes }: SearchBudget) =>
  `${ENGINE_BUILD}-${ranks}x${nodes}`;

/** The shared store of `search`'s answers (./answerStore.ts), keyed by position. */
const searchStore = (search: SearchBudget, root?: string) =>
  answerStore<SearchAnswer>('search', searchSettings(search), root);

/**
 * A sketch as its store keeps it: the analysis at the first whole depth of
 * `SKETCH_DEPTH` (final where the search ended sooner, a mate), and the moves
 * it was given, as a search's `line` has them.
 */
export type SketchAnswer = Analysis & { readonly line?: string };

/** The settings a sketch was searched under: the build and the depth. */
export const SKETCH_SETTINGS = `${ENGINE_BUILD}-d${SKETCH_DEPTH}`;

/** The shared store of sketches, keyed by `sketchId`. */
export const sketchStore = (root?: string) =>
  answerStore<SketchAnswer>('sketch', SKETCH_SETTINGS, root);

/** How the sketch store tells sketches apart: by position, and ranks where a sketch ranks more than the app's search (`widerRanks`). */
export const sketchId = (key: string, ranks: number | undefined) =>
  ranks ? `${key} x${ranks}` : key;

/** How many times one engine may stop (crash, or never answer) before the import gives up. */
const MAX_RESTARTS = 5;

/** Stockfish in Node on `engines` engines (`nodeStockfish`), with one store. */
export interface NodeStockfish {
  evaluate: Evaluate;
  stop: () => void;
  /** Watches a position on the next free engine, for a search the store doesn't keep. */
  watch: PoolWatch;
}

/**
 * Starts `engines` engines (each single-threaded, so up to one per core),
 * searching with `search`, and keeps their answers in the store of `search`'s
 * answers under `root` (./answerStore.ts; default: the committed one). Each
 * search waits for the next free engine, first asked first served, and a
 * position asked for while it is being searched waits for that search. An
 * engine that crashes or stops answering is replaced; a position that stops
 * `TRIES` engines (src/engine/uciEngine.ts) rejects its search, and an engine
 * that can't be started at first, or stops more than `MAX_RESTARTS` times
 * (a replacement failing to start included), ends the import.
 */
export async function nodeStockfish(
  search: SearchBudget = CHECK_SEARCH,
  engines = 1,
  root?: string,
): Promise<NodeStockfish> {
  if (!Number.isInteger(engines) || engines < 1) throw new Error(`Not an engine count: ${engines}`);
  const store = searchStore(search, root);
  const pool = enginePool(
    await Promise.all(Array.from({ length: engines }, () => startEngine(search))),
  );

  const searching = shareRunning<FinalAnalysis>();
  let searched = 0;
  // What the store keeps stands, so a rerun gets what this run got.
  const kept = (known: SearchAnswer): FinalAnalysis => {
    if ('lines' in known) return { lines: known.lines, depth: known.depth, final: true };
    const { best, ...evaluation } = known.evaluation;
    return settledAnalysis(evaluation, best);
  };
  const searchAndKeep = async (line: readonly string[], key: string) => {
    const analysis = await finalAnalysis((watcher) => pool.watch(line, watcher));
    const [{ uci, evaluation }] = analysis.lines;
    const stood = store.add(key, {
      line: line.join(' '),
      evaluation: { ...evaluation, ...(uci && { best: uci }) },
      // A search ranking several moves keeps them all; the engine check's keeps only its best.
      ...(search.ranks > 1 && { lines: analysis.lines, depth: analysis.depth }),
    });
    if (++searched % 100 === 0) console.log(`engine check: ${searched} positions searched`);
    return kept(stood.value);
  };
  const evaluate: Evaluate = async (line, key) => {
    const known = store.get(key)?.value;
    return known ? kept(known) : searching(key, () => searchAndKeep(line, key));
  };
  return { evaluate, stop: pool.stop, watch: pool.watch };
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
    else connect().catch(restart);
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
    watch: stockfish.watch,
    stop() {
      connection?.detach();
      engine?.terminate?.();
    },
  };
}

function giveUp(error: unknown): never {
  console.error(error);
  process.exit(1);
}
