/**
 * The opportunity finder's host in Node (src/opportunity): it answers the
 * finder's requests from the answer stores (./answerStore.ts) and asks
 * lichess and Stockfish for the missing ones. The opportunities report (./opportunities.ts)
 * and the importer's opportunities step (./finds.ts) both run the finder on it.
 *
 * The opponent's replies come from one source for a whole run (`LevelSource`):
 * the lichess explorer (which needs a token, as ./index.ts says), with the
 * band's Maia network (`maiaForBand`) estimating where too few games reach a
 * position (`Answers.estimate`), or, for a run from a position, Maia at a
 * rating (./maia.ts), whose shares are estimates and never thin. Maia's are
 * worked out again on each run, on as many threads as the run has engines,
 * and kept only in memory.
 * Stockfish's searches come from the app's engine in Node: sketches stop at the
 * first whole depth of `SKETCH_DEPTH` (ranking more moves where a request
 * needs more than the app's search: `widerRanks`), full searches are the
 * app's (`APP_SEARCH`). Node has no Patricia, so a walk here tries none of
 * its moves (`Limits.patriciaMoves`). Every lichess and Stockfish answer but
 * the short searches of the sacrifices goes into the stores at once, so a rerun asks only about positions none has seen
 * and a stopped run resumes: a lesson's run uses the committed stores every
 * lesson shares; a run from a position with no lesson (`positionHost`) keeps
 * its own under .cache/answers, which git ignores, since no lesson is rebuilt
 * from it.
 */

import { type Analysis, finalAnalysis, sketched } from '@/evaluation/evaluation';
import type { Lesson, Uci } from '@/lesson/lesson';
import { guideOrder } from '@/lesson/mistakes';
import { findOpportunities, type FinderInput, type FinderResult } from '@/opportunity/finder';
import {
  type Answers,
  estimateSource,
  isRepliesRequest,
  maiaReplies,
  type LevelSource,
  repliesFrom,
  type Replies,
  type SourceReplies,
  type Request,
  requestId,
  type Spot,
} from '@/opportunity/walk';
import { APP_SEARCH, widerRanks } from '@/stockfish/engine';
import { sacrificesOnly } from '@/stockfish/sacrifices';

import { LOCAL_STORE_ROOT } from './answerStore';
import type { Evaluate } from './engineCheck';
import { shareRunning } from './shareRunning';
import { type MaiaThreads, maiaThreads } from './maia';
import { type Explorer, type LichessExplorer, lichessExplorer } from './popularity';
import { nodeStockfish, type NodeStockfish, sketchId, sketchStore } from './stockfish';

/** The rating band the finder's limits (`LIMITS`) were tuned at: the report's default, and the band the importer's finds come from. */
export const FIND_BAND = 1400;

/** The first whole depth of at least `SKETCH_DEPTH` on `watch`'s engine, ranking `ranks` moves where set, or the final analysis if the search ends sooner. */
const sketch = (watch: NodeStockfish['watch'], line: readonly Uci[], ranks: number | undefined) =>
  new Promise<Analysis>((resolve, reject) => {
    let stop: (() => void) | undefined;
    let done = false;
    stop = watch(
      line,
      {
        update(analysis) {
          if (done || !sketched(analysis)) return;
          done = true;
          resolve(analysis);
          // The watch may answer before it returns its stop.
          queueMicrotask(() => stop?.());
        },
        fail: reject,
      },
      { ranks },
    );
  });

export interface FinderHost {
  /** What the host knows so far, for the finder (`FinderInput.answers`). */
  readonly answers: Answers;
  /** Gets every answer `requests` asks for. */
  readonly answer: (requests: readonly Request[]) => Promise<void>;
  /** The app's own search of a position, for a verdict on a move: `answers` doesn't learn it. */
  readonly evaluate: Evaluate;
  /** Stops the engine. */
  readonly stop: () => void;
}

/**
 * The host for a run over `lesson` in the explorer's `band`: the replies from
 * `explorer`, the searches from the stores, and its guide moves by
 * `guideOrder` for `lesson.side` (so `lesson` must hold the counts the order
 * reads).
 */
export const finderHost = async (
  lesson: Lesson,
  band: number,
  explorer: Explorer,
): Promise<FinderHost> =>
  (await bandHosts(lesson, [band], { ask: explorer, prefetch: explorer })).hosts[0];

/**
 * A host per band of `bands` over `lesson`, in their order, as `finderHost`
 * makes one: they share `engines` engines, the answer stores and the guide,
 * so a search one host got is known to all, and `stop` (any host's) stops
 * them all. The stores are under `root` (default: the committed ones, whose
 * hundreds of megabytes take seconds to open).
 */
export const bandHosts = (
  lesson: Lesson,
  bands: readonly number[],
  explorer: HostExplorer,
  engines = 1,
  root?: string,
): Promise<HostGroup> =>
  hosts(
    bands.map((band) => ({ from: 'lichess', band })),
    explorer,
    // The run is for `lesson.side`: its book moves (off the book, its unmarked moves), and every move of the erring side.
    ({ key }) => {
      const played = guideOrder(lesson, key, lesson.side);
      return played.length ? played.map((move) => move.uci) : undefined;
    },
    engines,
    root,
  );

/**
 * The host for a run from any position with replies from `source`, with no
 * lesson: no guide moves, so its punishing side plays Stockfish's best. Its
 * answers are shared by every such run, since each is keyed by its question.
 */
export const positionHost = async (source: LevelSource, engines = 1): Promise<FinderHost> =>
  (
    await hosts(
      [source],
      lichessExplorer({
        token: process.env.LICHESS_TOKEN,
        root: LOCAL_STORE_ROOT,
        asks: 'missing',
      }),
      undefined,
      engines,
      LOCAL_STORE_ROOT,
    )
  ).hosts[0];

/** The explorer hosts ask (`ask`) and their scouts fetch ahead with (`prefetch`). */
export type HostExplorer = Pick<LichessExplorer, 'ask' | 'prefetch'>;

/** Hosts sharing one engine pool, and what stops it. */
export interface HostGroup {
  readonly hosts: readonly FinderHost[];
  /**
   * Another set of the hosts, knowing only what they get asked for, but
   * sharing the stores, the engines and lichess, where a question
   * one set is waiting on waits for that answer instead of asking again:
   * to run ahead and fetch the answers a run on `hosts` will read. A set
   * asks for nothing more once `signal` aborts.
   */
  readonly scouts: (signal: AbortSignal) => readonly FinderHost[];
  /** The hosts' Maia threads, which take turns at the CPU gate. */
  readonly maia: MaiaThreads;
  readonly stop: () => void;
}

/**
 * A host per reply source of `sources`, lichess's replies from `explorer`,
 * keeping their searches in the stores under `root` (default: the committed
 * ones), with a lesson's `guideMoves`
 * where it has one, all searching on the same `engines` engines side by side
 * (each single-threaded, so up to one per core).
 */
async function hosts(
  sources: readonly LevelSource[],
  explorer: HostExplorer,
  guideMoves: Answers['guideMoves'] | undefined,
  engines: number,
  root?: string,
): Promise<HostGroup> {
  const sketches = sketchStore(root);
  const engine = await nodeStockfish(APP_SEARCH, engines, root);
  const maia = maiaThreads(engines);
  const stop = () => {
    engine.stop();
    maia.stop();
  };
  // The sketches being searched, by `sketchId`: a host asking for one waits for it.
  const sketching = shareRunning<void>();
  let searched = 0;
  // The best sacrifices found, by `sketchId`: the search is short enough to run again next time.
  const sacrifices = new Map<string, Analysis>();
  const findSacrifices = async ({ line, key }: Spot, ranks: number) => {
    const search = sacrificesOnly(line, ranks);
    const found = await finalAnalysis((watcher) => engine.watch(line, watcher, search));
    sacrifices.set(sketchId(key, ranks), found);
  };
  /** Sketches `spot` to `ranks` moves, unless the store has it or it is being sketched. */
  const sketchOnce = async (spot: Spot, ranks: number | undefined) => {
    const id = sketchId(spot.key, ranks);
    if (sketches.get(id)) return;
    await sketching(id, async () => {
      const { lines, depth, final } = await sketch(engine.watch, spot.line, ranks);
      sketches.add(id, { line: spot.line.join(' '), lines, depth, final });
    });
  };

  /** A set of hosts, each knowing what it was asked for. */
  const hostSet = (lichess: Explorer, signal?: AbortSignal): FinderHost[] => {
    const fulls = new Map<string, Analysis>();
    const analysis: Answers['analysis'] = ({ key }, asked) => {
      const ranks = widerRanks(asked);
      // A full search ranks the app's moves, so it stands in only for a sketch that ranks as many.
      return (!ranks && fulls.get(key)) || sketches.get(sketchId(key, ranks))?.value;
    };
    const evaluate: Evaluate = async (line, key) => {
      signal?.throwIfAborted();
      return engine.evaluate(line, key);
    };
    const search = async ({ kind, spot, ranks: asked }: Request) => {
      signal?.throwIfAborted();
      if (kind === 'patricia') throw new Error('Node has no Patricia');
      if (kind === 'full') fulls.set(spot.key, await engine.evaluate(spot.line, spot.key));
      else if (kind === 'sacrifices') await findSacrifices(spot, asked!);
      else await sketchOnce(spot, widerRanks(asked));
      if (++searched % 50 === 0) console.log(`${searched} searches`);
    };
    return sources.map((source): FinderHost => {
      const repliesAt = replySource(source, lichess, maia);
      const estimateAt = replySource(estimateSource(source), lichess, maia);
      // By position. Maia reads the moves before a position too, so a Maia run keeps
      // the answer from the first move order that reaches it.
      const replies = new Map<string, SourceReplies>();
      const estimates = new Map<string, Replies>();
      const ask = async ({ kind, spot }: Request) => {
        signal?.throwIfAborted();
        if (kind === 'replies') replies.set(spot.key, await repliesAt(spot));
        else estimates.set(spot.key, await estimateAt(spot));
      };
      /**
       * Gets every missing answer: lichess's replies one at a time, so a scout that
       * stops sends no more (the explorer is paced), Maia's and Stockfish's beside
       * them on their threads. They may arrive in any order: `settle` asks for each
       * position once a round, so no two answers here go to one position.
       */
      const answer = async (requests: readonly Request[]) => {
        const isPaced = ({ kind }: Request) => source.from === 'lichess' && kind === 'replies';
        const paced = requests.filter(isPaced);
        const askPaced = async () => {
          for (const request of paced) await ask(request);
        };
        await Promise.all([
          askPaced(),
          ...requests
            .filter((request) => !isPaced(request))
            .map((request) => (isRepliesRequest(request.kind) ? ask(request) : search(request))),
        ]);
      };
      return {
        answers: {
          replies: ({ key }) => replies.get(key),
          estimate: ({ key }) => estimates.get(key),
          analysis,
          sacrifices: ({ key }, ranks) => sacrifices.get(sketchId(key, ranks)),
          guideMoves,
        },
        answer,
        evaluate,
        stop,
      };
    });
  };
  return {
    hosts: hostSet(explorer.ask),
    scouts: (signal) => hostSet(explorer.prefetch, signal),
    maia,
    stop,
  };
}

/**
 * The replies at a position from `source`; lichess's come from `explorer`,
 * one for every band, so it asks each question once, and Maia's from `maia`.
 */
function replySource(
  source: LevelSource,
  explorer: Explorer,
  maia: MaiaThreads,
): (spot: Spot) => Promise<SourceReplies> {
  if (source.from === 'maia') {
    const { rating } = source;
    return async ({ line }) => maiaReplies(await maia.shares(rating, line));
  }
  return async ({ key }) => repliesFrom(key, await explorer(key, source.band));
}

/** A request to the host of one band (`BandRequest.band`, an index into `bandHosts`'s ratings). */
export interface BandRequest extends Request {
  readonly band: number;
}

/** Every band's host (`bandHosts`) as one, for `settle`: each request goes to its band's host. */
export const allBands = (hosts: readonly FinderHost[]) => ({
  answer: async (requests: readonly BandRequest[]) => {
    for (const [band, host] of hosts.entries())
      await host.answer(requests.filter((request) => request.band === band));
  },
});

/**
 * `measure` run on each of `hosts`, in their order: one after another, or with
 * `together` side by side.
 */
export async function inEach<T>(
  hosts: readonly FinderHost[],
  together: boolean,
  measure: (host: FinderHost) => Promise<T>,
): Promise<T[]> {
  if (together) return Promise.all(hosts.map(measure));
  const results: T[] = [];
  for (const host of hosts) results.push(await measure(host));
  return results;
}

/**
 * The value `compute` gives once the host has every answer it asks for:
 * `compute` asks for the missing ones through `ask` and returns undefined
 * until then. Example: the finder's whole run, or a cue's gain in another band.
 * Asking again for an answer the host just gave would never end, so it throws.
 */
export async function settle<T, R extends Request = Request>(
  host: { readonly answer: (requests: readonly R[]) => Promise<void> },
  compute: (ask: (request: R) => void) => T | undefined,
  log?: (round: number, missing: readonly R[]) => void,
): Promise<T> {
  const id = (request: Request & Partial<BandRequest>) => `${request.band} ${requestId(request)}`;
  let answered = new Set<string>();
  for (let round = 1; ; round++) {
    // A position `compute` reaches twice in one round asks once.
    const asked = new Map<string, R>();
    const value = compute((request) => asked.set(id(request), request));
    const requests = [...asked.values()];
    if (!requests.length && value !== undefined) return value;
    if (!requests.length) throw new Error('The finder is waiting on an answer it never asked for');
    const again = requests.find((request) => answered.has(id(request)));
    if (again) throw new Error(`The finder asks again for an answer it was given: ${id(again)}`);
    log?.(round, requests);
    await host.answer(requests);
    answered = new Set(requests.map(id));
  }
}

/**
 * `find`'s result once the host has every answer its requests ask for, like
 * the finder's run (`runFinder`); `each` sees every round's result.
 */
export const settleFind = <R extends { readonly requests: readonly Request[] }>(
  host: FinderHost,
  find: () => R,
  each?: (result: R) => void,
): Promise<R> =>
  settle(
    host,
    (ask) => {
      const result = find();
      result.requests.forEach(ask);
      each?.(result);
      return result;
    },
    (round, missing) => console.error(`round ${round}: ${missing.length} answers to get`),
  );

/** Where a run over `lesson` opens: its start, for its side. */
export const lessonStart = ({ start, side }: Lesson) => ({ start, line: [], side });

/** The finder's run from `from` (`lessonStart`, or any position), once every answer is in. */
export const runFinder = (
  host: FinderHost,
  from: Pick<FinderInput, 'start' | 'line' | 'side'>,
): Promise<FinderResult> =>
  settleFind(host, () => findOpportunities({ ...from, answers: host.answers }));
