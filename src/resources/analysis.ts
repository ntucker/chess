import {
  actionTypes,
  type Controller,
  type Manager,
  type Middleware,
  type State,
  useController,
  useQuery,
  useSubscription,
} from '@data-client/react';
import { useState } from 'react';
import { Endpoint, Entity } from '@data-client/rest';

import { useHeldState, useInFront } from '@/context/inFront';
import type { WatchOptions } from '@/engine/uciEngine';
import {
  type Analysis,
  type AnalysisLine,
  type EvaluationEngine,
  finalAnalysis,
  type FinalAnalysis,
  finalOnly,
  isFinal,
  resultEvaluation,
  settledAnalysis,
  type Watcher,
} from '@/evaluation/evaluation';
import { lastPosition } from '@/game/replay';
import { maiaEvaluation } from '@/maia/engine';
import { JUDGE_RATING } from '@/maia/maia';
import { CANDIDATE_NODES, patricia } from '@/patricia/engine';
import { liteStockfish, MOVES_NODES } from '@/stockfish/engine';
import { watchSacrifices } from '@/stockfish/sacrifices';

/**
 * The engines whose analyses the store keeps: those that judge positions
 * (`EvaluationEngine`), and Patricia, whose top moves the set-up finder
 * tries as candidates (`CANDIDATE_NODES`).
 */
export type AnalysisEngine = EvaluationEngine | 'patricia';

/**
 * A search `getAnalysis` runs: one that keeps one analysis of the position
 * (`SingleSearch`), or one of some moves alone that keeps one for each
 * (`MovesSearch`).
 */
export type AnalysisSearch = SingleSearch | MovesSearch;

/** A search kept in one `PositionAnalysis`: of every move of a position, or of its sacrifices. */
export type SingleSearch = WholeSearch | SacrificeSearch;

/**
 * A search of every move of a position, kept in a `PositionAnalysis` of its
 * own: an engine's; or one that ranks `ranks` moves (`WatchOptions.ranks`),
 * the set-up finder's, which ranks more of its side's moves than the app's
 * search (`Limits.boardMoves`), and Patricia's for it.
 */
export type WholeSearch = AnalysisEngine | RankedSearch;

/** An engine's search that ranks `ranks` moves of its own. */
interface RankedSearch {
  readonly engine: AnalysisEngine;
  readonly ranks: number;
}

/**
 * Stockfish's search of a position's piece sacrifices alone (`sacrificesAfter`),
 * ranking the best `ranks`: the set-up finder's, which tries them as
 * candidates (`Limits.sacrifices`). It names no move where there are none.
 */
interface SacrificeSearch {
  readonly engine: 'stockfish';
  readonly ranks: number;
  readonly among: 'sacrifices';
}

/**
 * Stockfish's search of `only` some moves of a position, ranking them all
 * (`WatchOptions.only`): its early look, of `MOVES_NODES` positions, at a
 * list's rows its own search doesn't rank (`useRowVerdicts`). Made by
 * `movesSearch`. It keeps a `PositionAnalysis` for each move, never one for
 * them all, so a move keeps what it was judged whichever others a list shows
 * with it.
 */
export interface MovesSearch {
  readonly engine: 'stockfish';
  readonly only: readonly string[];
}

/** The search of `moves` (UCI, legal, at least one) alone, the same whatever their order. */
export const movesSearch = (moves: readonly string[]): MovesSearch => ({
  engine: 'stockfish',
  only: [...moves].sort(),
});

/** A `search` of the position after `line`. */
export interface PositionSearch {
  readonly search: AnalysisSearch;
  readonly line: readonly string[];
}

/** `search`'s engine, and its ranks or its moves where it has its own. */
const searchParts = (
  search: AnalysisSearch,
): {
  engine: AnalysisEngine;
  ranks?: number;
  among?: SacrificeSearch['among'];
  only?: readonly string[];
} => (typeof search === 'string' ? { engine: search } : search);

/**
 * How `engine` judges the position after `moves` (UCI, space-separated), or
 * `only` one move there: one record per engine, position and number of moves
 * ranked (`ranks`, where a search ranks its own) or move, whichever screen
 * asks. Stockfish's deepens while its search runs; once `final`, it never
 * changes.
 */
export class PositionAnalysis extends Entity implements Analysis {
  readonly engine: AnalysisEngine = 'stockfish';
  readonly moves: string = '';
  /** How many moves its search ranks, where not the engine's own number (`WatchOptions.ranks`). */
  readonly ranks?: number;
  /** Which of the position's moves its search looks at, where not all of them (`SacrificeSearch`). */
  readonly among?: SacrificeSearch['among'];
  /** The one move its line judges (UCI), where a search of only some moves did (`MovesSearch`). */
  readonly only?: string;
  readonly lines: readonly AnalysisLine[] = [];
  readonly depth: number = 0;
  readonly final: boolean = false;

  pk() {
    const ranks = this.ranks ? ` x${this.ranks}` : '';
    const among = this.among ? ` ${this.among}` : '';
    const only = this.only ? ` only ${this.only}` : '';
    return `${this.engine}${ranks}${among}${only} ${this.moves}`;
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

const ofMoves = (search: AnalysisSearch): search is MovesSearch => !!searchParts(search).only;

/** Which `PositionAnalysis` holds `search`'s analysis of the position after `line`. */
export function analysisKey(search: SingleSearch, line: readonly string[]) {
  const { engine, ranks, among } = searchParts(search);
  return { engine, moves: line.join(' '), ...(ranks && { ranks }), ...(among && { among }) };
}

/** Which `PositionAnalysis` holds how a `MovesSearch` judges `uci` in the position after `line`. */
const moveKey = (line: readonly string[], uci: string) =>
  ({ engine: 'stockfish', moves: line.join(' '), only: uci }) as const;

/** The records `analysis`, what `search` of the position after `line` has found, is kept in. */
export const recordsOf = (search: AnalysisSearch, line: readonly string[], analysis: Analysis) =>
  ofMoves(search)
    ? // Stockfish names the move of every line.
      analysis.lines.map((found) => ({
        ...moveKey(line, found.uci!),
        ...analysis,
        lines: [found],
      }))
    : [{ ...analysisKey(search, line), ...analysis }];

/**
 * Tells `watcher` how `search` judges the position after `line`: each deeper
 * depth of Stockfish's or Patricia's search, then its final one (`UciEngine.watch`). Maia
 * and a finished game (scored by its result: 1, 0.5 or 0) answer final at
 * once; a drawn game's result scores none of the moves still legal there, so
 * a search of only some is run all the same. Returns a function that stops
 * watching.
 */
function watchAnalysis(
  search: AnalysisSearch,
  line: readonly string[],
  watcher: Watcher,
  options?: WatchOptions,
): () => void {
  const { engine, among, ...own } = searchParts(search);
  const asked = { ...options, ...own };
  if (among)
    return watchSacrifices(line, watcher, (only) =>
      liteStockfish.watch(line, watcher, { ...asked, only }),
    );
  const { result } = lastPosition(line);
  if (engine === 'stockfish' && (!result || own.only))
    return liteStockfish.watch(line, watcher, own.only ? { ...asked, nodes: MOVES_NODES } : asked);
  if (engine === 'patricia' && !result)
    return patricia.watch(line, watcher, { ...asked, nodes: CANDIDATE_NODES });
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
 * How `search`'s engine judges the position after `line` (UCI moves from the starting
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
 * - `patricia`: Patricia's best moves for the set-up finder, from
 *   `CANDIDATE_NODES` positions. It needs PatriciaHost mounted (`useNeedsPatricia`).
 *
 * A `RankedSearch` ranks its own number of moves, and a `SacrificeSearch`
 * looks at the sacrifices alone. A `MovesSearch` has no one analysis to
 * answer with, so fetching it fails: search it with `useSearch`, and read
 * each move's with `useMoveAnalyses`.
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
 * useSearch('stockfish', next ?? null, { behind: true });
 * ```
 */
export const getAnalysisBehind = getAnalysis.extend({
  name: 'getAnalysisBehind',
  fetch: searchedTo({ behind: true }),
});

/** The fetch of `getAnalysis` and `getAnalysisBehind`: `search`'s final analysis, watched with `options`. */
function searchedTo(options?: WatchOptions) {
  return async (search: AnalysisSearch, line: readonly string[]) => {
    if (ofMoves(search))
      throw new Error('A search of only some moves keeps an analysis for each: use useSearch');
    return {
      ...analysisKey(search, line),
      ...(await finalAnalysis((watcher) => watchAnalysis(search, line, watcher, options))),
    };
  };
}

/**
 * Searches the position after `line` with `search` while its screen is in
 * front (`useInFront`): each depth goes into the store as it arrives
 * (`AnalysisManager`), and the search stops once no screen shows the position.
 * No search or a null line asks for nothing. With `behind`, it waits behind
 * every search a screen shows (`getAnalysisBehind`). It asks only after
 * rendering, so the web export, which pre-renders, never starts an engine.
 *
 * ```ts
 * useSearch('stockfish', judged ? line : null);
 * ```
 */
export function useSearch(
  search: AnalysisSearch | undefined,
  line: readonly string[] | null,
  { behind = false } = {},
) {
  const asks = useInFront() && search !== undefined && line !== null;
  useSubscription(
    behind ? getAnalysisBehind : getAnalysis,
    ...(asks ? ([search, line] as const) : ([null] as const)),
  );
}

/**
 * How `engine` judges the position after `line`, as far as it has got: for
 * Stockfish, the deepest depth its search has finished, which updates as it
 * goes deeper until it's `final`. Undefined until the first depth arrives,
 * and while `line` is null. It searches (`useSearch`, only while its screen
 * is in front) unless `searches` is false: then it only reads what the store
 * has, for a screen that runs its own searches (the review).
 *
 * ```ts
 * const analysis = useAnalysis('stockfish', line);
 * const best = analysis?.lines[0].uci;
 * ```
 */
export function useAnalysis(
  engine: EvaluationEngine,
  line: readonly string[] | null,
  searches = true,
): Analysis | undefined {
  useSearch(engine, searches ? line : null);
  return useQuery(PositionAnalysis, ...(line ? [analysisKey(engine, line)] : [null]));
}

/** `engine`'s analysis of the position after each of `lines`, as far as the store has it. */
export const storedAnalyses = (
  ctrl: Controller,
  engine: EvaluationEngine,
  lines: readonly (readonly string[])[],
  state: State<unknown>,
) => lines.map((line) => ctrl.get(PositionAnalysis, analysisKey(engine, line), state));

/** How a `MovesSearch` judges each of `moves` in the position after `line`, as far as the store has it. */
const storedMoves = (
  ctrl: Controller,
  line: readonly string[],
  moves: readonly string[],
  state: State<unknown>,
) => moves.map((uci) => ctrl.get(PositionAnalysis, moveKey(line, uci), state));

/**
 * `engine`'s final analysis of the position after each of `lines`
 * (`finalOnly`), as far as the screen's store has them (`useHeldState`): the
 * same array until one of them changes. Every depth of every search writes
 * the store, so what is worked out from it holds through those that finish
 * none of these.
 *
 * ```ts
 * const analyses = useFinalAnalyses('stockfish', lines);
 * const labels = useMemo(() => analyses.map(label), [analyses]);
 * ```
 */
export function useFinalAnalyses(
  engine: EvaluationEngine,
  lines: readonly (readonly string[])[],
): readonly (FinalAnalysis | undefined)[] {
  const ctrl = useController();
  const state = useHeldState();
  const finals = storedAnalyses(ctrl, engine, lines, state).map(finalOnly);
  const [kept, setKept] = useState(finals);
  if (sameItems(kept, finals)) return kept;
  setKept(finals);
  return finals;
}

/**
 * Stockfish's analysis of each of `moves` in the position after `line`, from
 * whichever search of only some moves judged it (`MovesSearch`): one line,
 * how the position stands after it, as far as the screen's store has it.
 */
export function useMoveAnalyses(
  line: readonly string[],
  moves: readonly string[],
): readonly (Analysis | undefined)[] {
  const ctrl = useController();
  return storedMoves(ctrl, line, moves, useHeldState());
}

const sameItems = <T>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((item, n) => Object.is(item, b[n]));

/**
 * Why `search` of the position after `line` gave up (the engine stopped on
 * it too often), when it did: the error `AnalysisManager` stores.
 * `ctrl.invalidate(getAnalysis, search, line)` clears it and starts the
 * search again for a screen still showing the position. A screen that shows
 * it later starts it again too, and the error stays until that search
 * reports a depth.
 */
export const analysisError = (
  ctrl: Controller,
  search: AnalysisSearch,
  line: readonly string[],
  state: State<unknown>,
) => ctrl.getError(getAnalysis, search, line, state);

/** How far a search has got with a position, as the screen's store has it (`searchState`). */
export type SearchState = 'none' | 'started' | 'final' | 'failed';

/**
 * How far `search` has got with the position after `line`: not asked
 * (`none`), deepening (`started`), done (`final`), or given up (`failed`).
 *
 * ```ts
 * const waiting = lines.find((line) => searchState(ctrl, 'stockfish', line, state) !== 'final');
 * ```
 */
export function searchState(
  ctrl: Controller,
  search: AnalysisSearch,
  line: readonly string[],
  state: State<unknown>,
): SearchState {
  const stored = ofMoves(search)
    ? storedMoves(ctrl, line, search.only, state)
    : [ctrl.get(PositionAnalysis, analysisKey(search, line), state)];
  if (stored.every(isFinal)) return 'final';
  if (analysisError(ctrl, search, line, state)) return 'failed';
  return stored.some(Boolean) ? 'started' : 'none';
}

/** A position some screen shows (`useAnalysis`), and its search's watch, while it runs. */
interface Shown extends PositionSearch {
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
 * too, for anything waiting on it (a `MovesSearch`'s only fills its
 * records). A position no screen shows any more stops being searched
 * (`UciEngine.watch`).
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
        (action.endpoint === getAnalysis || action.endpoint === getAnalysisBehind)
      ) {
        const [search, line] = action.args as [AnalysisSearch, readonly string[]];
        const behind = action.endpoint === getAnalysisBehind;
        if (action.type === actionTypes.SUBSCRIBE) this.show(action.key, { search, line, behind });
        else this.hide(action.key);
        return;
      }
      if (action.type !== actionTypes.INVALIDATE) return next(action);
      // Once its error is cleared, a search that gave up starts again for
      // the screens still showing it, through either endpoint.
      await next(action);
      if (this.paused) return;
      for (const shown of this.shown.values()) {
        if (!shown.release && getAnalysis.key(shown.search, shown.line) === action.key) {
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

  protected show(key: string, entry: Omit<Shown, 'count' | 'release'>) {
    const shown = this.shown.get(key) ?? { ...entry, count: 0 };
    this.shown.set(key, shown);
    if (++shown.count === 1 && !this.paused) this.run(shown);
  }

  protected hide(key: string) {
    const shown = this.shown.get(key);
    if (!shown || --shown.count > 0) return;
    shown.release?.();
    this.shown.delete(key);
  }

  /** Starts `shown`'s analysis, unless the store has all of it, final. */
  protected run(shown: Shown) {
    const { controller: ctrl } = this;
    const { search, line, behind } = shown;
    const reached = searchState(ctrl, search, line, ctrl.getState());
    if (reached === 'final') return;
    // A search started again, by a later visit, stops counting as one that
    // gave up once it reports a depth: invalidating clears the error. The
    // middleware checks `shown.release` only after the invalidate is
    // reduced, by when this has returned and set it, so it starts no second
    // search. Until a depth arrives the search may fail again at once, and
    // then asks for nothing more.
    let gaveUp = reached === 'failed';
    // False once it fails, which can happen before `watchAnalysis` returns.
    let running = true;
    const release = watchAnalysis(
      search,
      line,
      {
        update(analysis) {
          if (gaveUp && !analysis.final) void ctrl.invalidate(getAnalysis, search, line);
          gaveUp = false;
          const kept = recordsOf(search, line, analysis);
          // Only a search with one record answers `getAnalysis`.
          if (analysis.final && !ofMoves(search))
            ctrl.setResponse(getAnalysis, search, line, kept[0]);
          else ctrl.set([PositionAnalysis], kept);
        },
        // The screen keeps the last depth it showed. The error goes into the
        // store, so a screen can tell the search gave up (`analysisError`)
        // until it's invalidated or searched again.
        fail(error) {
          running = false;
          shown.release = undefined;
          ctrl.setError(getAnalysis, search, line, error);
        },
      },
      { behind },
    );
    if (running) shown.release = release;
  }
}
