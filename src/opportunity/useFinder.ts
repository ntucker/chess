import { useController, useLoading } from '@data-client/react';
import { INITIAL_FEN } from 'chessops/fen';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';

import { useHeldState, useInFront } from '@/context/inFront';
import { useNeedsPatricia, useNeedsStockfish } from '@/engine/demand';
import type { Color } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { guideOrder } from '@/lesson/mistakes';
import { accountsOf, hasAccount, hasAllWanted } from '@/profile/person';
import { hasWanted } from '@/profile/profile';
import {
  analysisError,
  analysisKey,
  getAnalysis,
  PositionAnalysis,
  useSearch,
  type SingleSearch,
} from '@/resources/analysis';
import { PersonProfile, usePerson, useProfileLoading } from '@/resources/profiles';
import {
  forgetRepliesError,
  type RepliesAsk,
  repliesError,
  storedReplies,
  useAskReplies,
} from '@/resources/replies';
import { useSettings } from '@/settings/SettingsProvider';
import { widerRanks } from '@/stockfish/engine';

import { LIVE_SETUP_LIMITS, LIVE_SETUP_SKETCHES } from './limits';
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
  /** Where the opponents' replies come from: lichess's games in a band, a Maia network's estimate, or a person's games, Maia at their level past them. */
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
  /** The set-up measured, once every answer it needs is in: none where it traps nothing. */
  readonly setup?: Setup;
  /** Its lines as far as the answers go (`pending` where they stop), measured or not. */
  readonly walked?: WalkedLines;
  /** Every answer it needs is in: the measure is done, whether or not it found a `setup`. */
  readonly whole: boolean;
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
 * explorer requests, some minutes. Once `whole` it stays as it is while `ask`
 * asks for the same set-up. Pass no `ask` once the set-up's lines are kept:
 * nothing is asked for. Against a person, it first loads their games
 * (`useSourceGames`): a saved set-up's whole measure replaces what it was
 * saved with, so one made without them would lose their counts.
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
  // The measure of `kept` once whole, and nothing more asked for it: a sketch it read can deepen into
  // another answer, as the board searches the set-up's lines, and would leave it part done again.
  const [done, setDone] = useState<{
    readonly of: typeof kept;
    readonly measure: ReturnType<typeof measureSetup>;
  }>();
  const ended = done && done.of === kept ? done.measure : undefined;
  const games = useSourceGames(ended ? undefined : ask?.source);
  const walk = useStoreWalk(games.whole && !ended ? kept : undefined, measureNearestFirst);
  const { result } = walk;
  if (result?.whole) setDone({ of: kept, measure: result });
  const measure = ended ?? result;
  return {
    setup: measure?.setup,
    walked: measure?.walked,
    whole: measure?.whole ?? false,
    running: games.running || walk.running,
    retry: games.retry ?? walk.retry,
  };
}

/**
 * The games `source` counts, `whole` once they are all on the device, as many
 * as are wanted of a person's: while the screen is in front, the ones missing
 * load, whoever is played now. It asks the store the walk reads
 * (`useHeldState`), since games that come while the screen is behind another
 * aren't in that one yet. Never whole once the learner has removed that
 * person, or an account of theirs: asking for its games would keep them on the device again
 * (`getPerson`). Any other source has none to load: it is asked position by
 * position.
 */
function useSourceGames(
  source: ReplySource | undefined,
): Pick<SetupMeasureRun, 'whole' | 'running' | 'retry'> {
  const ctrl = useController();
  const held = useHeldState();
  const { people } = useSettings();
  const person = source?.from === 'person' ? source : undefined;
  const isKept = !!person && accountsOf(person).every((id) => people.some(hasAccount(id)));
  const id = isKept ? person : undefined;
  const accounts = usePerson(id)?.accounts;
  const whole =
    !person || (!!id && hasAllWanted(ctrl.get(PersonProfile, id, held)?.accounts ?? []));
  const loads = useInFront() && !whole;
  // One account after the other.
  const missing = loads ? accounts?.find((account) => !hasWanted(account)) : undefined;
  const { loading, error, retry } = useProfileLoading(missing);
  const [askAgain, asking] = useLoading(retry);
  return {
    whole,
    running: loading || asking,
    retry: error ? () => void askAgain() : undefined,
  };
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
 * asking for the missing ones: the replies a few at a time
 * (`useAskReplies`), and each engine's one at a time behind every search a
 * screen shows (`getAnalysisBehind`), so the board's own searches never wait
 * for it. An answer that failed is asked again on `retry`; before that, only
 * if the store drops the failure (at a sign-in: `LichessTokens`, or in its
 * garbage collection). Behind another screen it asks for nothing (what asks
 * and searches waits on `useInFront`), and keeps its walk of the store as it
 * was (`useHeldState`), still `running` while that walk has answers to ask for.
 * `walk` must keep its identity between renders.
 */
function useStoreWalk<R extends { readonly requests: readonly Request[] }>(
  ask: FinderAsk | undefined,
  walk: (input: SetupInput) => R,
): { readonly result?: R; readonly running: boolean; readonly retry?: () => void } {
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
    const analysis = (search: SingleSearch, spot: Spot) =>
      ctrl.get(PositionAnalysis, analysisKey(search, spot.line), state);
    const answers: Answers = {
      replies: (spot) => storedReplies(ctrl, source, spot, state),
      estimate: (spot) => storedReplies(ctrl, estimateSource(source), spot, state),
      analysis: (spot, ranks) => analysis(searchOf('sketch', ranks), spot),
      patricia: (spot, ranks) => analysis(searchOf('patricia', ranks), spot),
      sacrifices: (spot, ranks) => analysis(searchOf('sacrifices', ranks), spot),
      guideMoves: lesson
        ? ({ key }) => {
            const moves = guideOrder(lesson, key, side);
            return moves.length ? moves.map((move) => move.uci) : undefined;
          }
        : undefined,
    };
    const result = walk({ start: INITIAL_FEN, line, side, answers });
    // An answer that failed is not asked again: the walk goes on where it can.
    const isFailed = ({ kind, spot, ranks }: Request) =>
      (isRepliesRequest(kind)
        ? repliesError(ctrl, sourceOf(kind, source), spot, state)
        : analysisError(ctrl, searchOf(kind, ranks), spot.line, state)) !== undefined;
    return {
      asking: result.requests.filter((request) => !isFailed(request)),
      failed: result.requests.filter(isFailed),
      result,
    };
  }, [ask, ctrl, state, walk]);

  const asking = worked?.asking ?? NO_REQUESTS;
  const stockfish = asking.find(({ kind }) => !isRepliesRequest(kind) && kind !== 'patricia');
  const patricia = asking.find(({ kind }) => kind === 'patricia');
  useNeedsStockfish(stockfish !== undefined);
  useNeedsPatricia(patricia !== undefined);
  useSearchBehind(stockfish);
  useSearchBehind(patricia);
  useAskReplies(ask ? repliesAsks(asking, ask.source) : NO_ASKS);

  const failed = worked?.failed ?? NO_REQUESTS;
  return {
    result: worked?.result,
    running: asking.length > 0,
    // Clearing an answer's error asks for it again: the replies through `useAskReplies`,
    // Stockfish's through the manager, which restarts a search that gave up once it is invalidated.
    retry:
      ask && failed.length
        ? () => {
            for (const { kind, spot, ranks } of failed) {
              if (isRepliesRequest(kind))
                void forgetRepliesError(ctrl, sourceOf(kind, ask.source), spot);
              else void ctrl.invalidate(getAnalysis, searchOf(kind, ranks), spot.line);
            }
          }
        : undefined,
  };
}

const NO_REQUESTS: readonly Request[] = [];
const NO_ASKS: readonly RepliesAsk[] = [];

/** The source a request for replies asks in a run from `source`: `estimateSource` for an estimate. */
const sourceOf = (kind: 'replies' | 'estimate', source: ReplySource) =>
  kind === 'estimate' ? estimateSource(source) : source;

/** What `requests` ask for replies, in a run from `source`: whom, and where. */
const repliesAsks = (requests: readonly Request[], source: ReplySource): RepliesAsk[] =>
  requests.flatMap(({ kind, spot }) =>
    isRepliesRequest(kind) ? [{ source: sourceOf(kind, source), spot }] : [],
  );

/**
 * The search that answers a request of `kind` for `ranks` moves: Patricia's,
 * Stockfish's of the sacrifices alone, or its usual one, which ranks its own
 * only where it needs more moves than the app's search (`widerRanks`).
 */
function searchOf(kind: Request['kind'], ranks: number | undefined): SingleSearch {
  if (kind === 'sacrifices') return { engine: 'stockfish', ranks: ranks!, among: 'sacrifices' };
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
