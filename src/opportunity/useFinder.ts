import { type Controller, type State, useController } from '@data-client/react';
import { INITIAL_FEN } from 'chessops/fen';
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';

import { useHeldState, useInFront } from '@/context/inFront';
import { useNeedsPatricia, useNeedsStockfish } from '@/engine/demand';
import type { Color } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { guideOrder } from '@/lesson/mistakes';
import {
  type AnalysisSearch,
  analysisError,
  analysisKey,
  getAnalysis,
  PositionAnalysis,
  useSearch,
} from '@/resources/analysis';
import { getExplorerCounts } from '@/resources/explorer';
import { getMaiaShares } from '@/resources/maia';
import { widerRanks } from '@/stockfish/engine';

import { LIVE_SETUP_LIMITS, LIVE_SETUP_SKETCHES, MIN_GAMES } from './limits';
import {
  estimateSetups,
  measureSetup,
  type Setup,
  type SetupInput,
  type WalkedLines,
} from './setups';
import {
  type Answers,
  estimateSource,
  isRepliesRequest,
  maiaReplies,
  type SourceReplies,
  repliesFrom,
  type ReplySource,
  type Request,
  type Spot,
} from './walk';

/** Where a run of the finder opens, and whose replies it reads. */
export interface FinderAsk {
  /** The moves from the starting position to where it opens (`SetupInput.line`). */
  readonly line: readonly Uci[];
  /** The side looking for opportunities: the one that punishes. */
  readonly side: Color;
  /** Where the opponents' replies come from: lichess's games in a band, or a Maia network's estimate. */
  readonly source: ReplySource;
  /** A lesson whose guide the punishing side follows where it has moves (`guideOrder`). */
  readonly lesson?: Lesson;
}

/** A run of the set-up estimate (`estimateSetups`) as far as the answers in the store take it. */
export interface SetupRun {
  /** The moves from the starting position to where it runs from, which each set-up's line follows. */
  readonly line: readonly Uci[];
  /** The set-ups found so far, best first. */
  readonly setups: readonly Setup[];
  /**
   * Whether answers it can ask for are still missing: the run goes on. One
   * that failed (Stockfish gave up, Maia's network threw, lichess refused) is not asked again,
   * so the run can end without what lies beyond it.
   */
  readonly running: boolean;
  /** Asks again for the answers that failed; none while none has. */
  readonly retry?: () => void;
  /**
   * Searches further: the run stopped at its sketch budget (`Limits.sketches`)
   * with positions left, and this raises the budget by as much again. None
   * while it runs or when nothing was left.
   */
  readonly more?: () => void;
}

const NO_LINE: readonly Uci[] = [];
const NO_SETUPS: readonly Setup[] = [];

/**
 * How many replies are asked for at once: Maia's worker answers one after
 * another, and lichess's explorer one request every 2.5 s (`pacedExplorer`).
 */
const REPLIES_AT_ONCE = 4;

/**
 * The set-ups from `ask`'s position, estimated in the app (`estimateSetups`,
 * with `LIVE_SETUP_LIMITS`): a pure function of the answers the store has
 * (the replies from `ask.source`, Stockfish lite's analyses), worked out
 * again as they arrive, so nothing is stored but the answers (`useStoreWalk`).
 * The estimate asks nearest first, so the closest set-ups show within
 * seconds and the rest follow, until it has sketched its budget
 * (`LIVE_SETUP_SKETCHES`); `more` lets it go on. With no `ask`, nothing is
 * worked out or asked for.
 *
 * ```ts
 * const source = { from: 'maia', rating: 1500 } as const;
 * const run = useSetupFinder(listing ? { line, side: 'white', source } : undefined);
 * run.setups[0]?.line;
 * ```
 */
export function useSetupFinder(ask: FinderAsk | undefined): SetupRun {
  // The presses of `more`, counted only for the ask they were made on: a new ask starts afresh.
  const [deeper, setDeeper] = useState<{ ask: FinderAsk; presses: number }>();
  const presses = deeper && deeper.ask === ask ? deeper.presses : 0;
  const sketches = LIVE_SETUP_SKETCHES * (1 + presses);
  const estimate = useCallback(
    (input: SetupInput) => estimateSetups({ ...input, limits: { ...LIVE_SETUP_LIMITS, sketches } }),
    [sketches],
  );
  const { result, running, retry } = useStoreWalk(ask, estimate);
  return {
    line: ask?.line ?? NO_LINE,
    setups: result?.setups ?? NO_SETUPS,
    running,
    retry,
    more:
      ask && result?.cut && !running ? () => setDeeper({ ask, presses: presses + 1 }) : undefined,
  };
}

/** A set-up's measure (`measureSetup`) in the app, as far as the answers in the store take it. */
export interface SetupMeasureRun {
  /** The set-up measured, once every answer it needs is in. */
  readonly setup?: Setup;
  /** Its lines as far as the answers go (`pending` where they stop), measured or not. */
  readonly walked?: WalkedLines;
  /** Answers it can ask for are still missing: the measure goes on. */
  readonly running: boolean;
  /** Asks again for the answers that failed; none while none has. */
  readonly retry?: () => void;
}

/**
 * The set-up `ask.line`'s last move enters, measured in the app
 * (`measureSetup`) as a function of the store, as `useSetupFinder` estimates
 * (`useStoreWalk`): Stockfish's full searches behind the board's, the
 * shallowest first, so its first level of lines shows first and deeper ones
 * fill in (`walked`). On a phone a whole guide is about 50 searches and 12
 * explorer requests, some minutes. Pass no `ask` once the set-up's lines are
 * kept: nothing is asked for.
 *
 * ```ts
 * const run = useSetupMeasure(open ? { line, side: 'black', source } : undefined);
 * run.walked?.lines;
 * ```
 */
export function useSetupMeasure(ask: FinderAsk | undefined): SetupMeasureRun {
  // As text, so a new ask of the same set-up (its finder run sharpening its numbers) doesn't start it again.
  const asked = ask && JSON.stringify([ask.line, ask.side, ask.source]);
  const lesson = ask?.lesson;
  const kept = useMemo(() => {
    if (!asked) return undefined;
    const [line, side, source] = JSON.parse(asked) as [Uci[], Color, ReplySource];
    return { line, side, source, lesson };
  }, [asked, lesson]);
  const { result, running, retry } = useStoreWalk(kept, measureNearestFirst);
  return { setup: result?.setup, walked: result?.walked, running, retry };
}

/** `measureSetup` asking for the answers nearest the set-up first (`nearestFirst`). */
const measureNearestFirst = (input: SetupInput) => {
  const measured = measureSetup(input);
  return { ...measured, requests: nearestFirst(measured.requests) };
};

/** `requests` the fewest moves from the start first, else in the order asked. */
const nearestFirst = (requests: readonly Request[]) =>
  [...requests].sort((a, b) => a.spot.line.length - b.spot.line.length);

/**
 * `walk` (a pure walk of the answers so far, like `estimateSetups`) on
 * `ask`, worked out from the answers in the store (the replies from
 * `ask.source`, Stockfish's and Patricia's analyses) again as they arrive,
 * asking for the missing ones: the replies a few at a time, and each
 * engine's one at a time behind every search a screen shows
 * (`getAnalysisBehind`), so the board's own searches never wait for it. An
 * answer that failed is not asked again until `retry`. Behind another screen
 * it asks for nothing (its searches and engines wait on `useInFront`), and
 * keeps its walk of the store as it was (`useHeldState`), still `running`
 * while that walk has answers to ask for.
 * `walk` must keep its identity between renders.
 */
function useStoreWalk<R extends { readonly requests: readonly Request[] }>(
  ask: FinderAsk | undefined,
  walk: (input: SetupInput) => R,
): { readonly result?: R; readonly running: boolean; readonly retry?: () => void } {
  const inFront = useInFront();
  const ctrl = useController();
  // Worked out behind the screen's own renders: a walk takes 5 to 12 ms in Node
  // (more on a phone), and the store changes at every depth of every search.
  // Only with something to walk: a deferred store renders the screen again
  // after each of those changes. An ask with no deferred store yet walks the
  // current one, or its list would show nothing found until one came.
  const held = useHeldState();
  const asked = ask ? held : undefined;
  const state = useDeferredValue(asked) ?? asked;
  const worked = useMemo(() => {
    if (!ask || !state) return undefined;
    const { line, side, source, lesson } = ask;
    const stores = replyStores(ctrl, source);
    const analysis = (search: AnalysisSearch, spot: Spot) =>
      ctrl.get(PositionAnalysis, analysisKey(search, spot.line), state);
    const answers: Answers = {
      replies: (spot) => stores.replies.at(spot, state),
      estimate: (spot) => stores.estimate.at(spot, state),
      analysis: (spot, ranks) => analysis(searchOf('sketch', ranks), spot),
      patricia: (spot, ranks) => analysis(searchOf('patricia', ranks), spot),
      guideMoves: lesson
        ? ({ key }) => {
            const moves = guideOrder(lesson, key, side);
            return moves.length ? moves.map((move) => move.uci) : undefined;
          }
        : undefined,
    };
    const result = walk({ start: INITIAL_FEN, line, side, answers });
    // An answer that failed is not asked again: the walk goes on where it can.
    const isFailed = ({ kind, spot, ranks }: Request) => {
      const store = storeFor(stores, kind);
      return store
        ? store.failed(spot, state)
        : analysisError(ctrl, searchOf(kind, ranks), spot.line, state) !== undefined;
    };
    return {
      asking: result.requests.filter((request) => !isFailed(request)),
      failed: result.requests.filter(isFailed),
      result,
    };
  }, [ask, ctrl, state, walk]);

  const asking = worked?.asking ?? NO_REQUESTS;
  const stockfish = asking.find(({ kind }) => kind === 'sketch' || kind === 'full');
  const patricia = asking.find(({ kind }) => kind === 'patricia');
  useNeedsStockfish(stockfish !== undefined);
  useNeedsPatricia(patricia !== undefined);
  useSearchBehind(stockfish);
  useSearchBehind(patricia);
  // As text, so the effect runs again only when the positions asked about change.
  const wanted = JSON.stringify(
    asking
      .filter(({ kind }) => isRepliesRequest(kind))
      .slice(0, REPLIES_AT_ONCE)
      .map(({ kind, spot }) => ({ kind, spot })),
  );
  useEffect(() => {
    if (!ask || !inFront) return;
    const stores = replyStores(ctrl, ask.source);
    // A failure is stored as the answer's error, which ends asking for it.
    for (const { kind, spot } of JSON.parse(wanted) as Request[])
      void storeFor(stores, kind)?.ask(spot);
  }, [ask, ctrl, inFront, wanted]);

  const failed = worked?.failed ?? NO_REQUESTS;
  return {
    result: worked?.result,
    running: asking.length > 0,
    // Clearing an answer's error asks for it again: the replies through the effect, Stockfish's
    // through the manager, which restarts a search that gave up once it is invalidated.
    retry:
      ask && failed.length
        ? () => {
            const stores = replyStores(ctrl, ask.source);
            for (const { kind, spot, ranks } of failed) {
              const store = storeFor(stores, kind);
              if (store) void store.again(spot);
              else void ctrl.invalidate(getAnalysis, searchOf(kind, ranks), spot.line);
            }
          }
        : undefined,
  };
}

const NO_REQUESTS: readonly Request[] = [];

/**
 * The stores a run from `source` reads replies from: `replies`, and
 * `estimate` (`estimateSource`) for where too few games reach a position.
 */
function replyStores(ctrl: Controller, source: ReplySource) {
  return {
    replies: replyStore(ctrl, source),
    estimate: replyStore(ctrl, estimateSource(source)),
  };
}

/** The store a request of `kind` reads (`replyStores`); undefined for a search. */
const storeFor = (stores: ReturnType<typeof replyStores>, kind: Request['kind']) =>
  isRepliesRequest(kind) ? stores[kind] : undefined;

/**
 * The search that answers a request of `kind` for `ranks` moves: Patricia's,
 * or Stockfish's, which ranks its own only where it needs more moves than
 * the app's search (`widerRanks`).
 */
function searchOf(kind: Request['kind'], ranks: number | undefined): AnalysisSearch {
  const engine = kind === 'patricia' ? 'patricia' : 'stockfish';
  const own = engine === 'patricia' ? ranks : widerRanks(ranks);
  return own ? { engine, ranks: own } : engine;
}

/** Runs the search `request` asks for, if any, behind every search a screen shows. */
function useSearchBehind(request: Request | undefined) {
  useSearch(request && searchOf(request.kind, request.ranks), request?.spot.line ?? null, {
    behind: true,
  });
}

/**
 * The replies from `source` in the store: those at a spot, whether asking for
 * them failed, asking for them if the store lacks them, and asking again.
 */
function replyStore(ctrl: Controller, source: ReplySource) {
  if (source.from === 'maia') {
    const { rating } = source;
    return {
      at: (spot: Spot, state: State<unknown>): SourceReplies | undefined => {
        const estimate = ctrl.getResponse(getMaiaShares, rating, spot.line, state).data;
        return estimate && maiaReplies(estimate.shares);
      },
      failed: (spot: Spot, state: State<unknown>) =>
        ctrl.getError(getMaiaShares, rating, spot.line, state) !== undefined,
      ask: (spot: Spot) => ctrl.fetchIfStale(getMaiaShares, rating, spot.line),
      again: (spot: Spot) => ctrl.invalidate(getMaiaShares, rating, spot.line),
    };
  }
  const { band } = source;
  return {
    at: (spot: Spot, state: State<unknown>): SourceReplies | undefined => {
      const counted = ctrl.getResponse(getExplorerCounts, band, spot.key, state).data;
      return counted && repliesFrom(spot.key, counted.counts, MIN_GAMES, counted.total);
    },
    failed: (spot: Spot, state: State<unknown>) =>
      ctrl.getError(getExplorerCounts, band, spot.key, state) !== undefined,
    ask: (spot: Spot) => ctrl.fetchIfStale(getExplorerCounts, band, spot.key),
    again: (spot: Spot) => ctrl.invalidate(getExplorerCounts, band, spot.key),
  };
}
