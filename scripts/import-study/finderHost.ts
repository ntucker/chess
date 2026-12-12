/**
 * The opportunity finder's host in Node (src/opportunity): it answers the
 * finder's requests from a lesson's own answers files and asks lichess and
 * Stockfish for the missing ones. The opportunities report (./opportunities.ts)
 * and the importer's opportunities step (./finds.ts) both run the finder on it.
 *
 * The opponent's replies come from one source for a whole run (`ReplySource`):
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
 * its moves (`Limits.patriciaMoves`). Every lichess and Stockfish answer is appended to the run's
 * own files, so a rerun asks only about positions none has seen and a stopped
 * run resumes: a lesson's are
 * answers/<lesson>-opportunities-{explorer,sketch,full}.jsonl, which no other
 * step reads or prunes (commit them); a run from a position with no lesson
 * (`positionHost`) shares .cache/opportunities/, which git ignores, since no
 * lesson is rebuilt from it.
 */
import { join } from 'node:path';

import { type Analysis, SKETCH_DEPTH, sketched } from '@/evaluation/evaluation';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { guideOrder } from '@/lesson/mistakes';
import { findOpportunities, type FinderInput, type FinderResult } from '@/opportunity/finder';
import type { MaiaRating } from '@/maia/ratings';
import { MIN_GAMES } from '@/opportunity/limits';
import {
  type Answers,
  estimateSource,
  isRepliesRequest,
  maiaReplies,
  type ReplySource,
  type Replies,
  type SourceReplies,
  repliesFrom,
  type Request,
  requestId,
  type Spot,
} from '@/opportunity/walk';
import { APP_SEARCH, widerRanks } from '@/stockfish/engine';

import { answersFile } from './jsonLines';
import { shareRunning } from './shareRunning';
import { type MaiaThreads, maiaThreads, nodeMaiaShares } from './maia';
import { type ExplorerAnswer, lichessExplorer, type LichessExplorer } from './popularity';
import { nodeStockfish, type NodeStockfish } from './stockfish';

/** The rating band the finder's limits (`LIMITS`) were tuned at: the report's default, and the band the importer's finds come from. */
export const FIND_BAND = 1400;

const ROOT = join(__dirname, '../..');

/**
 * A sketch as its answers file keeps it, with whether its search ended before
 * `SKETCH_DEPTH` (a mate): rows written before `final` was kept are final when
 * they stop short of it.
 */
interface SketchRow extends Pick<Analysis, 'lines' | 'depth'> {
  readonly key: string;
  readonly final?: boolean;
  /** How many moves it ranks, where more than the app's search (`widerRanks`). */
  readonly ranks?: number;
}

/** How the answers file tells sketches apart: by position, and ranks where a sketch has its own. */
const sketchId = (key: string, ranks: number | undefined) => (ranks ? `${key} x${ranks}` : key);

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
  /** Stops the engine. */
  readonly stop: () => void;
}

/**
 * The host for a run over `lesson` in the explorer's `band`: the replies and
 * searches from the lesson's answers files, and its guide moves by
 * `guideOrder` for `lesson.side` (so `lesson` must hold the counts the order
 * reads).
 */
export const finderHost = async (lesson: Lesson, band: number): Promise<FinderHost> =>
  (await bandHosts(lesson, [band])).hosts[0];

/**
 * A host per band of `bands` over `lesson`, in their order, as `finderHost`
 * makes one: they share `engines` engines, the answers files and the guide,
 * so a search one host got is known to all, and `stop` (any host's) stops
 * them all. Lichess is asked about a position only where the lesson's own
 * explorer answers (./index.ts) don't hold it.
 */
export const bandHosts = (
  lesson: Lesson,
  bands: readonly number[],
  engines = 1,
): Promise<HostGroup> =>
  hosts(
    bands.map((band) => ({ from: 'lichess', band })),
    join(ROOT, `scripts/import-study/answers/${lesson.id}-opportunities-`),
    // The run is for `lesson.side`: its book moves (off the book, its unmarked moves), and every move of the erring side.
    ({ key }) => {
      const played = guideOrder(lesson, key, lesson.side);
      return played.length ? played.map((move) => move.uci) : undefined;
    },
    engines,
    join(ROOT, `scripts/import-study/answers/${lesson.id}-explorer.jsonl`),
  );

/**
 * The host for a run from any position with replies from `source`, with no
 * lesson: no guide moves, so its punishing side plays Stockfish's best. Its
 * answers are shared by every such run, since each is keyed by its position.
 */
export const positionHost = async (source: ReplySource, engines = 1): Promise<FinderHost> =>
  (await hosts([source], join(ROOT, '.cache/opportunities/'), undefined, engines)).hosts[0];

/** Hosts sharing one engine pool, and what stops it. */
export interface HostGroup {
  readonly hosts: readonly FinderHost[];
  /**
   * Another set of the hosts, knowing only what they get asked for, but
   * sharing the answers files, the engines and lichess, where a question
   * one set is waiting on waits for that answer instead of asking again:
   * to run ahead and fetch the answers a run on `hosts` will read. A set
   * asks for nothing more once `signal` aborts.
   */
  readonly scouts: (signal: AbortSignal) => readonly FinderHost[];
  readonly stop: () => void;
}

/**
 * A host per reply source of `sources`, keeping their answers in
 * `<prefix>{explorer,sketch,full}.jsonl` (lichess's after the answers in
 * `explorerFallback`, where given), with a lesson's `guideMoves` where it has
 * one, all searching on the same `engines` engines side by side (each
 * single-threaded, so up to one per core).
 */
async function hosts(
  sources: readonly ReplySource[],
  prefix: string,
  guideMoves?: Answers['guideMoves'],
  engines = 1,
  explorerFallback?: string,
): Promise<HostGroup> {
  const path = (kind: 'explorer' | 'sketch' | 'full') => `${prefix}${kind}.jsonl`;
  const explorer = sources.some(({ from }) => from === 'lichess')
    ? lichessExplorer({
        token: process.env.LICHESS_TOKEN,
        cacheFile: path('explorer'),
        fallbackFile: explorerFallback,
      })
    : undefined;
  const sketches = answersFile<SketchRow>(
    path('sketch'),
    (row) => sketchId(row.key, row.ranks),
    () => true,
  );
  const engine = await nodeStockfish(path('full'), APP_SEARCH, engines);
  const maia = maiaThreads(engines);
  const stop = () => {
    engine.stop();
    maia.stop();
  };
  // The sketches being searched, by `sketchId`: a host asking for one waits for it.
  const sketching = shareRunning<void>();
  let searched = 0;
  /** Sketches `spot` to `ranks` moves, unless the answers file has it or it is being sketched. */
  const sketchOnce = async (spot: Spot, ranks: number | undefined) => {
    const id = sketchId(spot.key, ranks);
    if (sketches.get(id)) return;
    await sketching(id, async () => {
      const { lines, depth, final } = await sketch(engine.watch, spot.line, ranks);
      sketches.add({ key: spot.key, lines, depth, final, ...(ranks && { ranks }) });
    });
  };

  /** A set of hosts, each knowing what it was asked for. */
  const hostSet = (signal?: AbortSignal): FinderHost[] => {
    const fulls = new Map<string, Analysis>();
    const analysis: Answers['analysis'] = ({ key }, asked) => {
      const ranks = widerRanks(asked);
      const row = sketches.get(sketchId(key, ranks));
      const final = row && (row.final ?? row.depth < SKETCH_DEPTH);
      const sketched = row && { lines: row.lines, depth: row.depth, final: !!final };
      // A full search ranks the app's moves, so it stands in only for a sketch that ranks as many.
      return (!ranks && fulls.get(key)) || sketched;
    };
    const search = async ({ kind, spot, ranks: asked }: Request) => {
      signal?.throwIfAborted();
      if (kind === 'patricia') throw new Error('Node has no Patricia');
      if (kind === 'full') fulls.set(spot.key, await engine.evaluate(spot.line, spot.key));
      else await sketchOnce(spot, widerRanks(asked));
      if (++searched % 50 === 0) console.log(`${searched} searches`);
    };
    return sources.map((source): FinderHost => {
      const repliesAt = replySource(source, explorer, maia);
      const estimateAt = replySource(estimateSource(source), explorer, maia);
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
       * Gets every missing answer: lichess's replies one at a time (the explorer
       * is paced), Maia's and Stockfish's beside them on their threads.
       */
      const answer = async (requests: readonly Request[]) => {
        const paced = ({ kind }: Request) => kind === 'replies' && source.from === 'lichess';
        const asked = async () => {
          for (const request of requests.filter(paced)) await ask(request);
        };
        await Promise.all([
          asked(),
          ...requests
            .filter((request) => !paced(request))
            .map((request) => (isRepliesRequest(request.kind) ? ask(request) : search(request))),
        ]);
      };
      return {
        answers: {
          replies: ({ key }) => replies.get(key),
          estimate: ({ key }) => estimates.get(key),
          analysis,
          guideMoves,
        },
        answer,
        stop,
      };
    });
  };
  return { hosts: hostSet(), scouts: hostSet, stop };
}

/**
 * The replies at a position from `source`; lichess's come from `explorer`,
 * one for every band, so its pacing holds across them, and Maia's from `maia`.
 */
function replySource(
  source: ReplySource,
  explorer: LichessExplorer | undefined,
  maia: MaiaThreads,
): (spot: Spot) => Promise<SourceReplies> {
  if (source.from === 'maia') {
    const { rating } = source;
    return async ({ line }) => maiaReplies(await maia.shares(rating, line));
  }
  if (!explorer) throw new Error('A lichess source needs the explorer');
  return async ({ key }) => explorerReplies(key, await explorer.ask(key, source.band));
}

/** Maia `rating`'s replies after a line from the start (`nodeMaiaShares`), as the finder's. */
export function maiaRepliesAt(rating: MaiaRating): (line: readonly Uci[]) => SourceReplies {
  const shares = nodeMaiaShares(rating);
  return (line) => maiaReplies(shares(line));
}

/** The explorer's answer at `key` as the finder's replies (`repliesFrom`, thin under `MIN_GAMES`). */
export const explorerReplies = (key: PositionKey, { counts, total }: ExplorerAnswer) =>
  repliesFrom(key, counts, MIN_GAMES, total);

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
