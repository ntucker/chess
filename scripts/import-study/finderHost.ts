/**
 * The opportunity finder's host in Node (src/opportunity): it answers the
 * finder's requests from a lesson's own answers files and asks lichess and
 * Stockfish for the missing ones. The opportunities report (./opportunities.ts)
 * and the importer's opportunities step (./finds.ts) both run the finder on it.
 *
 * The opponent's replies come from one source for a whole run (`ReplySource`):
 * the lichess explorer (which needs a token, as ./index.ts says), where a thin
 * position ends the search for mistakes, or, for a run from a position, Maia
 * at a rating (./maia.ts), whose shares are estimates and never thin, worked
 * out again on each run and kept only in memory.
 * Stockfish's searches come from the app's engine in Node: sketches stop at the
 * first whole depth of `SKETCH_DEPTH`, full searches are the app's
 * (`APP_SEARCH`). Every lichess and Stockfish answer is appended to the run's
 * own files, so a rerun asks only about positions none has seen and a stopped
 * run resumes: a lesson's are
 * answers/<lesson>-opportunities-{explorer,sketch,full}.jsonl, which no other
 * step reads or prunes (commit them); a run from a position with no lesson
 * (`positionHost`) shares .cache/opportunities/, which git ignores, since no
 * lesson is rebuilt from it.
 */
import { join } from 'node:path';

import type { UciEngine } from '@/engine/uciEngine';
import { type Analysis, SKETCH_DEPTH, sketched } from '@/evaluation/evaluation';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { guideOrder } from '@/lesson/mistakes';
import { findOpportunities, type FinderInput, type FinderResult } from '@/opportunity/finder';
import { MIN_GAMES } from '@/opportunity/limits';
import {
  type Answers,
  maiaReplies,
  type ReplySource,
  type Replies,
  repliesFrom,
  type Request,
  type Spot,
} from '@/opportunity/walk';
import { APP_SEARCH } from '@/stockfish/engine';

import { answersFile } from './jsonLines';
import { nodeMaiaShares } from './maia';
import { type ExplorerAnswer, lichessExplorer, type LichessExplorer } from './popularity';
import { nodeStockfish } from './stockfish';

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
}

/** The first whole depth of at least `SKETCH_DEPTH` on `watch`'s engine, or the final analysis if the search ends sooner. */
const sketch = (watch: UciEngine['watch'], line: readonly Uci[]) =>
  new Promise<Analysis>((resolve, reject) => {
    let stop: (() => void) | undefined;
    let done = false;
    stop = watch(line, {
      update(analysis) {
        if (done || !sketched(analysis)) return;
        done = true;
        resolve(analysis);
        // The watch may answer before it returns its stop.
        queueMicrotask(() => stop?.());
      },
      fail: reject,
    });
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
 * makes one: they share one engine, the answers files and the guide, so a
 * search one host got is known to all, and `stop` (any host's) stops them all.
 */
export const bandHosts = (lesson: Lesson, bands: readonly number[]): Promise<HostGroup> =>
  hosts(
    bands.map((band) => ({ from: 'lichess', band })),
    join(ROOT, `scripts/import-study/answers/${lesson.id}-opportunities-`),
    // The run is for `lesson.side`: its book moves (off the book, its unmarked moves), and every move of the erring side.
    ({ key }) => {
      const played = guideOrder(lesson, key, lesson.side);
      return played.length ? played.map((move) => move.uci) : undefined;
    },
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
  readonly stop: () => void;
}

/**
 * A host per reply source of `sources`, keeping their answers in
 * `<prefix>{explorer,sketch,full}.jsonl`, with a lesson's `guideMoves` where
 * it has one, all searching on the same `engines` engines side by side (each
 * single-threaded, so up to one per core).
 */
async function hosts(
  sources: readonly ReplySource[],
  prefix: string,
  guideMoves?: Answers['guideMoves'],
  engines = 1,
): Promise<HostGroup> {
  const path = (kind: 'explorer' | 'sketch' | 'full') => `${prefix}${kind}.jsonl`;
  const explorer = sources.some(({ from }) => from === 'lichess')
    ? lichessExplorer({ token: process.env.LICHESS_TOKEN, cacheFile: path('explorer') })
    : undefined;
  const sketches = answersFile<SketchRow>(
    path('sketch'),
    (row) => row.key,
    () => true,
  );
  const pool = await Promise.all(
    Array.from({ length: engines }, () => nodeStockfish(path('full'), APP_SEARCH)),
  );
  const fulls = new Map<string, Analysis>();
  const analysis: Answers['analysis'] = ({ key }) => {
    const row = sketches.get(key);
    const final = row && (row.final ?? row.depth < SKETCH_DEPTH);
    return fulls.get(key) ?? (row && { lines: row.lines, depth: row.depth, final: !!final });
  };

  type Engine = (typeof pool)[number];
  let searched = 0;
  const search = async ({ kind, spot }: Request, engine: Engine) => {
    if (kind === 'full') fulls.set(spot.key, await engine.evaluate(spot.line, spot.key));
    else if (!sketches.get(spot.key)) {
      const { lines, depth, final } = await sketch(engine.watch, spot.line);
      sketches.add({ key: spot.key, lines, depth, final });
    }
    if (++searched % 50 === 0) console.log(`${searched} searches`);
  };
  const stop = () => pool.forEach((engine) => engine.stop());

  const hosted = sources.map((source): FinderHost => {
    const repliesAt = replySource(source, explorer);
    // By position. Maia reads the moves before a position too, so a Maia run keeps
    // the answer from the first move order that reaches it.
    const replies = new Map<string, Replies>();
    const ask = async ({ spot }: Request) => {
      replies.set(spot.key, await repliesAt(spot));
    };
    /**
     * Gets every missing answer: the replies one at a time (the explorer is paced),
     * Stockfish's beside them, each engine taking the next search as it finishes one.
     */
    const answer = async (requests: readonly Request[]) => {
      const isReplies = ({ kind }: Request) => kind === 'replies';
      const searches = requests.filter((request) => !isReplies(request));
      const work = async (engine: Engine) => {
        for (let next = searches.shift(); next; next = searches.shift()) await search(next, engine);
      };
      const asked = async () => {
        for (const request of requests.filter(isReplies)) await ask(request);
      };
      await Promise.all([asked(), ...pool.map(work)]);
    };
    return {
      answers: { replies: ({ key }) => replies.get(key), analysis, guideMoves },
      answer,
      stop,
    };
  });
  return { hosts: hosted, stop };
}

/**
 * The replies at a position from `source`; lichess's come from `explorer`,
 * one for every band, so its pacing holds across them.
 */
function replySource(
  source: ReplySource,
  explorer: LichessExplorer | undefined,
): (spot: Spot) => Promise<Replies> {
  if (source.from === 'maia') {
    const shares = nodeMaiaShares(source.rating);
    return async ({ line }) => maiaReplies(shares(line));
  }
  if (!explorer) throw new Error('A lichess source needs the explorer');
  return async ({ key }) => explorerReplies(key, await explorer.ask(key, source.band));
}

/** The explorer's answer at `key` as the finder's replies (`repliesFrom`, thin under `MIN_GAMES`). */
export const explorerReplies = (key: PositionKey, { counts, total }: ExplorerAnswer) =>
  repliesFrom(key, counts, MIN_GAMES, total);

/**
 * The value `compute` gives once the host has every answer it asks for:
 * `compute` asks for the missing ones through `ask` and returns undefined
 * until then. Example: the finder's whole run, or a cue's gain in another band.
 * Asking again for an answer the host just gave would never end, so it throws.
 */
export async function settle<T>(
  host: FinderHost,
  compute: (ask: (request: Request) => void) => T | undefined,
  log?: (round: number, missing: number) => void,
): Promise<T> {
  const id = ({ kind, spot }: Request) => `${kind} ${spot.key}`;
  let answered = new Set<string>();
  for (let round = 1; ; round++) {
    const requests: Request[] = [];
    const value = compute((request) => requests.push(request));
    if (!requests.length && value !== undefined) return value;
    if (!requests.length) throw new Error('The finder is waiting on an answer it never asked for');
    const again = requests.find((request) => answered.has(id(request)));
    if (again) throw new Error(`The finder asks again for an answer it was given: ${id(again)}`);
    log?.(round, requests.length);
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
    (round, missing) => console.error(`round ${round}: ${missing} answers to get`),
  );

/** Where a run over `lesson` opens: its start, for its side. */
export const lessonStart = ({ start, side }: Lesson) => ({ start, line: [], side });

/** The finder's run from `from` (`lessonStart`, or any position), once every answer is in. */
export const runFinder = (
  host: FinderHost,
  from: Pick<FinderInput, 'start' | 'line' | 'side'>,
): Promise<FinderResult> =>
  settleFind(host, () => findOpportunities({ ...from, answers: host.answers }));
