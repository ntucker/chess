import {
  type Controller,
  type State,
  StateContext,
  useController,
  useSubscription,
} from '@data-client/react';
import { INITIAL_FEN } from 'chessops/fen';
import { use, useDeferredValue, useEffect, useMemo, useState } from 'react';

import { useNeedsStockfish } from '@/engine/demand';
import type { Color } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { guideOrder } from '@/lesson/mistakes';
import {
  analysisError,
  analysisKey,
  getAnalysis,
  getAnalysisBehind,
  PositionAnalysis,
} from '@/resources/analysis';
import { getExplorerCounts } from '@/resources/explorer';
import { maiaForBand } from '@/maia/ratings';
import { getMaiaShares } from '@/resources/maia';

import { LIVE_SETUP_LIMITS, LIVE_SETUP_SKETCHES, MIN_GAMES } from './limits';
import { estimateSetups, type Setup } from './setups';
import {
  type Answers,
  maiaReplies,
  type Replies,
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
 * again as they arrive, so nothing is stored but the answers. It asks for the
 * missing ones: the replies a few at a time, and Stockfish's one at a time
 * behind every search a screen shows (`getAnalysisBehind`), so the board's own
 * searches never wait for it. The estimate asks nearest first, so the closest
 * set-ups show within seconds and the rest follow, until it has sketched
 * `LIVE_SETUP_SKETCHES` positions; `more` lets it go on. Pass no `ask` while the
 * screen isn't in front: nothing is worked out or asked for.
 *
 * ```ts
 * const source = { from: 'maia', rating: 1500 } as const;
 * const run = useSetupFinder(focused ? { line, side: 'white', source } : undefined);
 * run.setups[0]?.line;
 * ```
 */
export function useSetupFinder(ask: FinderAsk | undefined): SetupRun {
  const ctrl = useController();
  // The presses of `more`, counted only for the ask they were made on: a new ask starts afresh.
  const [deeper, setDeeper] = useState<{ ask: FinderAsk; presses: number }>();
  const presses = deeper && deeper.ask === ask ? deeper.presses : 0;
  const sketches = LIVE_SETUP_SKETCHES * (1 + presses);
  // Worked out behind the screen's own renders: a walk takes 5 to 12 ms in Node
  // (more on a phone), and the store changes at every depth of every search.
  const state = useDeferredValue(use(StateContext));
  const result = useMemo(() => {
    if (!ask) return undefined;
    const { line, side, source, lesson } = ask;
    const stores = replyStores(ctrl, source);
    const { estimate } = stores;
    const answers: Answers = {
      replies: (spot) => stores.replies.at(spot, state),
      ...(estimate && { estimate: (spot: Spot) => estimate.at(spot, state) }),
      analysis: (spot) => ctrl.get(PositionAnalysis, analysisKey('stockfish', spot.line), state),
      guideMoves: lesson
        ? ({ key }) => {
            const moves = guideOrder(lesson, key, side);
            return moves.length ? moves.map((move) => move.uci) : undefined;
          }
        : undefined,
    };
    const { requests, setups, cut } = estimateSetups({
      start: INITIAL_FEN,
      line,
      side,
      answers,
      limits: { ...LIVE_SETUP_LIMITS, sketches },
    });
    // An answer that failed is not asked again: the walk goes on where it can.
    const isFailed = ({ kind, spot }: (typeof requests)[number]) => {
      const store = storeFor(stores, kind);
      return store
        ? store.failed(spot, state)
        : analysisError(ctrl, 'stockfish', spot.line, state) !== undefined;
    };
    return {
      asking: requests.filter((request) => !isFailed(request)),
      failed: requests.filter(isFailed),
      setups,
      cut,
    };
  }, [ask, ctrl, state, sketches]);

  const asking = result?.asking ?? [];
  const search = asking.find(({ kind }) => !isReplies(kind));
  useNeedsStockfish(search !== undefined);
  useSubscription(
    getAnalysisBehind,
    ...(search ? (['stockfish', search.spot.line] as const) : ([null] as const)),
  );
  // As text, so the effect runs again only when the positions asked about change.
  const wanted = JSON.stringify(
    asking
      .filter(({ kind }) => isReplies(kind))
      .slice(0, REPLIES_AT_ONCE)
      .map(({ kind, spot }) => ({ kind, spot })),
  );
  useEffect(() => {
    if (!ask) return;
    const stores = replyStores(ctrl, ask.source);
    // A failure is stored as the answer's error, which ends asking for it.
    for (const { kind, spot } of JSON.parse(wanted) as Request[])
      void storeFor(stores, kind)?.ask(spot);
  }, [ask, ctrl, wanted]);

  const failed = result?.failed ?? [];
  const running = asking.length > 0;
  return {
    line: ask?.line ?? NO_LINE,
    setups: result?.setups ?? NO_SETUPS,
    running,
    // Clearing an answer's error asks for it again: the replies through the effect, Stockfish's
    // through the manager, which restarts a search that gave up once it is invalidated.
    retry:
      ask && failed.length
        ? () => {
            const stores = replyStores(ctrl, ask.source);
            for (const { kind, spot } of failed) {
              const store = storeFor(stores, kind);
              if (store) void store.again(spot);
              else void ctrl.invalidate(getAnalysis, 'stockfish', spot.line);
            }
          }
        : undefined,
    more:
      ask && result?.cut && !running ? () => setDeeper({ ask, presses: presses + 1 }) : undefined,
  };
}

/** Whether a request of `kind` asks for replies (counts or Maia's estimate), not a search. */
const isReplies = (kind: Request['kind']) => kind === 'replies' || kind === 'estimate';

/**
 * The stores a run from `source` reads replies from: `replies`, and for
 * lichess's counts, Maia's `estimate` for where too few games reach a
 * position, by the band's network (`maiaForBand`).
 */
function replyStores(ctrl: Controller, source: ReplySource) {
  return {
    replies: replyStore(ctrl, source),
    estimate:
      source.from === 'lichess'
        ? replyStore(ctrl, { from: 'maia', rating: maiaForBand(source.band) })
        : undefined,
  };
}

/** The store a request of `kind` reads (`replyStores`); undefined for a search. */
const storeFor = (stores: ReturnType<typeof replyStores>, kind: Request['kind']) =>
  kind === 'replies' ? stores.replies : kind === 'estimate' ? stores.estimate : undefined;

/**
 * The replies from `source` in the store: those at a spot, whether asking for
 * them failed, asking for them if the store lacks them, and asking again.
 */
function replyStore(ctrl: Controller, source: ReplySource) {
  if (source.from === 'maia') {
    const { rating } = source;
    return {
      at: (spot: Spot, state: State<unknown>): Replies | undefined => {
        const shares = ctrl.getResponse(getMaiaShares, rating, spot.line, state).data;
        return shares && maiaReplies(shares);
      },
      failed: (spot: Spot, state: State<unknown>) =>
        ctrl.getError(getMaiaShares, rating, spot.line, state) !== undefined,
      ask: (spot: Spot) => ctrl.fetchIfStale(getMaiaShares, rating, spot.line),
      again: (spot: Spot) => ctrl.invalidate(getMaiaShares, rating, spot.line),
    };
  }
  const { band } = source;
  return {
    at: (spot: Spot, state: State<unknown>): Replies | undefined => {
      const counted = ctrl.getResponse(getExplorerCounts, band, spot.key, state).data;
      return counted && repliesFrom(spot.key, counted.counts, MIN_GAMES, counted.total);
    },
    failed: (spot: Spot, state: State<unknown>) =>
      ctrl.getError(getExplorerCounts, band, spot.key, state) !== undefined,
    ask: (spot: Spot) => ctrl.fetchIfStale(getExplorerCounts, band, spot.key),
    again: (spot: Spot) => ctrl.invalidate(getExplorerCounts, band, spot.key),
  };
}
