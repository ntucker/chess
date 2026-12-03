import {
  actionTypes,
  type Controller,
  type Manager,
  type Middleware,
  type State,
  useQuery,
  useSubscription,
} from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';

import type { WatchOptions } from '@/engine/uciEngine';
import {
  type Analysis,
  type AnalysisLine,
  type EvaluationEngine,
  finalAnalysis,
  isFinal,
  resultEvaluation,
  settledAnalysis,
  type Watcher,
} from '@/evaluation/evaluation';
import { lastPosition } from '@/game/replay';
import { maiaEvaluation } from '@/maia/engine';
import { JUDGE_RATING } from '@/maia/maia';
import { CANDIDATE_NODES, patricia } from '@/patricia/engine';
import { liteStockfish } from '@/stockfish/engine';

/**
 * The engines whose analyses the store keeps: those that judge positions
 * (`EvaluationEngine`), and Patricia, whose top moves the set-up finder
 * tries as candidates (`CANDIDATE_NODES`).
 */
export type AnalysisEngine = EvaluationEngine | 'patricia';

/**
 * How `engine` judges the position after `moves` (UCI, space-separated): one
 * record per engine, position and number of moves ranked (`ranks`, where a
 * search ranks its own), whichever screen asks. Stockfish's deepens while its
 * search runs; once `final`, it never changes.
 */
export class PositionAnalysis extends Entity implements Analysis {
  readonly engine: AnalysisEngine = 'stockfish';
  readonly moves: string = '';
  /** How many moves its search ranks, where not the engine's own number (`WatchOptions.ranks`). */
  readonly ranks?: number;
  readonly lines: readonly AnalysisLine[] = [];
  readonly depth: number = 0;
  readonly final: boolean = false;

  pk() {
    return `${this.engine}${this.ranks ? ` x${this.ranks}` : ''} ${this.moves}`;
  }

  static key = 'PositionAnalysis';

  /** A record only deepens: a final one is kept, and so is one deeper than what arrives. */
  static shouldUpdate(
    _existingMeta: unknown,
    _incomingMeta: unknown,
    existing: Analysis,
    incoming: Analysis,
  ) {
    return !existing.final && (incoming.final || incoming.depth > existing.depth);
  }
}

/** Which `PositionAnalysis` holds `engine`'s analysis of the position after `line`, ranking `ranks` moves where set. */
export const analysisKey = (engine: AnalysisEngine, line: readonly string[], ranks?: number) => ({
  engine,
  moves: line.join(' '),
  ...(ranks && { ranks }),
});

/**
 * Tells `watcher` how `engine` judges the position after `line`: each deeper
 * depth of Stockfish's search, then its final one (`UciEngine.watch`). Maia
 * and a finished game (scored by its result: 1, 0.5 or 0) answer final at
 * once. Returns a function that stops watching.
 */
function watchAnalysis(
  engine: AnalysisEngine,
  line: readonly string[],
  watcher: Watcher,
  options?: WatchOptions,
): () => void {
  const { result } = lastPosition(line);
  if (engine === 'stockfish' && !result) return liteStockfish.watch(line, watcher, options);
  if (engine === 'patricia' && !result)
    return patricia.watch(line, watcher, { ...options, nodes: CANDIDATE_NODES });
  let watching = true;
  (result ? Promise.resolve(resultEvaluation(result)) : maiaEvaluation(JUDGE_RATING, line)).then(
    (evaluation) => {
      if (watching) watcher.update(settledAnalysis(evaluation));
    },
    (error: Error) => {
      if (watching) watcher.fail(error);
    },
  );
  return () => {
    watching = false;
  };
}

/**
 * How `engine` judges the position after `line` (UCI moves from the starting
 * position), once its analysis is final: its best moves, best first, each
 * with how the position stands after it (`Analysis`). Both engines run on
 * the device, off the main thread. A finished game is scored by its result
 * instead (1, 0.5 or 0). Kept for as long as the app runs.
 *
 * - `stockfish`: Stockfish 19 lite (src/stockfish), its three best moves
 *   from one search of the app's budget (`APP_SEARCH`). It needs
 *   StockfishHost mounted.
 * - `maia`: Maia 1900's value head, how players of that rating tend to score
 *   from here (src/maia). One line, with no move.
 *
 * Screens that show an analysis as it deepens read it with `useAnalysis`;
 * this is for what needs the final one, like the Stockfish opponent's move.
 *
 * ```ts
 * const { lines } = await ctrl.fetchIfStale(getAnalysis, 'stockfish', ['e2e4']);
 * ```
 */
export const getAnalysis = new Endpoint(searchedTo(), {
  schema: PositionAnalysis,
  name: 'getAnalysis',
  // Kept while the app runs, so no position is searched twice: about 200
  // bytes a position, beside each engine's own hash table (Stockfish's 16 MB).
  dataExpiryLength: Infinity,
});

/**
 * `getAnalysis` for a search that waits behind every other one (`behind` in
 * `UciEngine.watch`): subscribed to, it runs only once nothing a screen
 * shows is searching, and never stops a search the board waits on. Its
 * analysis goes into the same `PositionAnalysis` as `getAnalysis`'s. For
 * work in the background, like the opportunity finder's searches.
 *
 * ```ts
 * useSubscription(getAnalysisBehind, ...(next ? (['stockfish', next] as const) : [null]));
 * ```
 */
export const getAnalysisBehind = getAnalysis.extend({
  name: 'getAnalysisBehind',
  fetch: searchedTo({ behind: true }),
});

/**
 * `getAnalysisBehind` for a search that ranks `ranks` moves of its own
 * (`WatchOptions.ranks`), kept in a `PositionAnalysis` of its own: the
 * set-up finder's, which ranks more of its side's moves than the app's
 * search (`Limits.ourMoves`), and Patricia's for it (`patricia`, its best
 * moves from `CANDIDATE_NODES` positions; it needs PatriciaHost mounted:
 * `useNeedsPatricia`).
 *
 * ```ts
 * useSubscription(getRankedAnalysis, ...(next ? ([{ engine: 'stockfish', ranks: 5 }, next] as const) : [null]));
 * ```
 */
export const getRankedAnalysis = new Endpoint(
  ({ engine, ranks }: RankedSearch, line: readonly string[]) =>
    searched(engine, line, { behind: true, ranks }),
  { schema: PositionAnalysis, name: 'getRankedAnalysis', dataExpiryLength: Infinity },
);

/** Which engine searches for `getRankedAnalysis`, and how many moves it ranks. */
export interface RankedSearch {
  readonly engine: AnalysisEngine;
  readonly ranks: number;
}

/** The fetch of `getAnalysis` and `getAnalysisBehind`: the final analysis, watched with `options`. */
function searchedTo(options?: WatchOptions) {
  return (engine: AnalysisEngine, line: readonly string[]) => searched(engine, line, options);
}

/** The final analysis of `engine`'s search of the position after `line`, watched with `options`. */
async function searched(engine: AnalysisEngine, line: readonly string[], options?: WatchOptions) {
  return {
    ...analysisKey(engine, line, options?.ranks),
    ...(await finalAnalysis((watcher) => watchAnalysis(engine, line, watcher, options))),
  };
}

/**
 * How `engine` judges the position after `line`, as far as it has got: for
 * Stockfish, the deepest depth its search has finished, which updates as it
 * goes deeper until it's `final`. Undefined until the first depth arrives,
 * and while `line` is null, which asks for nothing (a screen that isn't
 * focused, or the first render, which the web export pre-renders and so
 * must not start an engine; asking starts only after rendering). With
 * `searches` false it only reads what the store has, for a screen that runs
 * its own searches (the review).
 *
 * ```ts
 * const analysis = useAnalysis('stockfish', focused ? line : null);
 * const best = analysis?.lines[0].uci;
 * ```
 */
export function useAnalysis(
  engine: EvaluationEngine,
  line: readonly string[] | null,
  searches = true,
): Analysis | undefined {
  const asked = searches ? line : null;
  useSubscription(getAnalysis, ...(asked ? ([engine, asked] as const) : ([null] as const)));
  return useQuery(PositionAnalysis, ...(line ? [analysisKey(engine, line)] : [null]));
}

/** `engine`'s analysis of the position after each of `lines`, as far as the store has it. */
export const storedAnalyses = (
  ctrl: Controller,
  engine: EvaluationEngine,
  lines: readonly (readonly string[])[],
  state: State<unknown>,
) => lines.map((line) => ctrl.get(PositionAnalysis, analysisKey(engine, line), state));

/**
 * Why `engine`'s search of the position after `line` (ranking `ranks` moves
 * where set: `getRankedAnalysis`) gave up (the engine stopped on it too
 * often), when it did: the error `AnalysisManager` stores. `retryAnalysis`
 * clears it and starts the search again for a screen still showing the
 * position. A screen that shows it later starts it again too, and the error
 * stays until that search reports a depth.
 */
export const analysisError = (
  ctrl: Controller,
  engine: AnalysisEngine,
  line: readonly string[],
  state: State<unknown>,
  ranks?: number,
) =>
  ranks
    ? ctrl.getError(getRankedAnalysis, { engine, ranks }, line, state)
    : ctrl.getError(getAnalysis, engine, line, state);

/** Clears the error of a search that gave up (`analysisError`), which starts it again for a screen still showing it. */
export const retryAnalysis = (
  ctrl: Controller,
  engine: AnalysisEngine,
  line: readonly string[],
  ranks?: number,
) =>
  ranks
    ? ctrl.invalidate(getRankedAnalysis, { engine, ranks }, line)
    : ctrl.invalidate(getAnalysis, engine, line);

/** A position some screen shows (`useAnalysis`), and its search's watch, while it runs. */
interface Shown {
  readonly engine: AnalysisEngine;
  readonly line: readonly string[];
  /** How many moves its search ranks, where set (`WatchOptions.ranks`). */
  readonly ranks?: number;
  /** Searched behind every other position (`getAnalysisBehind`). */
  readonly behind: boolean;
  /** How many screens show it. */
  count: number;
  /** Stops watching Stockfish's search. */
  release?: () => void;
}

/**
 * Runs the analysis of each position a screen shows (`useAnalysis`, through
 * `useSubscription`): it's watched while any screen shows the position, and
 * each deeper depth goes into the store as it arrives, so every screen
 * showing that position updates. The final analysis settles `getAnalysis`
 * too, for anything waiting on it. A position no screen shows any more
 * stops being searched (`UciEngine.watch`).
 */
export class AnalysisManager implements Manager {
  protected controller!: Controller;
  protected shown = new Map<string, Shown>();
  protected paused = false;

  middleware: Middleware = (controller) => {
    this.controller = controller;
    return (next) => async (action) => {
      if (
        (action.type === actionTypes.SUBSCRIBE || action.type === actionTypes.UNSUBSCRIBE) &&
        (action.endpoint === getAnalysis ||
          action.endpoint === getAnalysisBehind ||
          action.endpoint === getRankedAnalysis)
      ) {
        const [first, line] = action.args as [AnalysisEngine | RankedSearch, readonly string[]];
        const { engine, ranks } =
          typeof first === 'string' ? { engine: first, ranks: undefined } : first;
        const behind = action.endpoint !== getAnalysis;
        if (action.type === actionTypes.SUBSCRIBE)
          this.show(action.key, { engine, line, ranks, behind });
        else this.hide(action.key);
        return;
      }
      if (action.type !== actionTypes.INVALIDATE) return next(action);
      // Once its error is cleared, a search that gave up starts again for
      // the screens still showing it, through either endpoint.
      await next(action);
      if (this.paused) return;
      for (const shown of this.shown.values()) {
        if (!shown.release && endpointKey(shown) === action.key) {
          this.run(shown);
        }
      }
    };
  };

  init() {
    this.paused = false;
    for (const shown of this.shown.values()) if (!shown.release) this.run(shown);
  }

  cleanup() {
    this.paused = true;
    for (const shown of this.shown.values()) {
      shown.release?.();
      shown.release = undefined;
    }
  }

  protected show(key: string, search: Omit<Shown, 'count' | 'release'>) {
    const shown = this.shown.get(key) ?? { ...search, count: 0 };
    this.shown.set(key, shown);
    if (++shown.count === 1 && !this.paused) this.run(shown);
  }

  protected hide(key: string) {
    const shown = this.shown.get(key);
    if (!shown || --shown.count > 0) return;
    shown.release?.();
    this.shown.delete(key);
  }

  /** Starts `shown`'s analysis, unless the store has its final one. */
  protected run(shown: Shown) {
    const { controller: ctrl } = this;
    const { engine, line, ranks, behind } = shown;
    const key = analysisKey(engine, line, ranks);
    const state = ctrl.getState();
    if (isFinal(ctrl.get(PositionAnalysis, key, state))) return;
    // A search started again, by a later visit, stops counting as one that
    // gave up once it reports a depth: invalidating clears the error. The
    // middleware checks `shown.release` only after the invalidate is
    // reduced, by when this has returned and set it, so it starts no second
    // search. Until a depth arrives the search may fail again at once, and
    // then asks for nothing more.
    let gaveUp = analysisError(ctrl, engine, line, state, ranks) !== undefined;
    // False once it fails, which can happen before `watchAnalysis` returns.
    let running = true;
    const release = watchAnalysis(
      engine,
      line,
      {
        update(analysis) {
          if (gaveUp && !analysis.final) void retryAnalysis(ctrl, engine, line, ranks);
          gaveUp = false;
          const record = { ...key, ...analysis };
          if (!analysis.final) ctrl.set(PositionAnalysis, key, record);
          else if (ranks) ctrl.setResponse(getRankedAnalysis, { engine, ranks }, line, record);
          else ctrl.setResponse(getAnalysis, engine, line, record);
        },
        // The screen keeps the last depth it showed. The error goes into the
        // store, so a screen can tell the search gave up (`analysisError`)
        // until it's invalidated or searched again.
        fail(error) {
          running = false;
          shown.release = undefined;
          if (ranks) ctrl.setError(getRankedAnalysis, { engine, ranks }, line, error);
          else ctrl.setError(getAnalysis, engine, line, error);
        },
      },
      { behind, ...(ranks && { ranks }) },
    );
    if (running) shown.release = release;
  }
}

/** The key of the endpoint that keeps `shown`'s final analysis and its error: `getRankedAnalysis`'s where it ranks its own, else `getAnalysis`'s. */
const endpointKey = ({ engine, line, ranks }: Shown) =>
  ranks ? getRankedAnalysis.key({ engine, ranks }, line) : getAnalysis.key(engine, line);
