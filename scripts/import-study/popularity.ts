/**
 * How often lichess players make each guide move, per rating band, from the
 * lichess opening explorer (`src/lichess/explorer.ts`), keeping its answers
 * in the store every lesson shares (./answerStore.ts).
 */

import { parsePosition, parsePositionKey, positionKey } from '@/game/replay';
import type {
  Lesson,
  LessonMove,
  LessonPosition,
  PopularitySources,
  PositionKey,
  Uci,
} from '@/lesson/lesson';
import { thousandths } from '@/lesson/finds';
import { MIN_GAMES, thinInSomeBand } from '@/lesson/share';
import {
  type LichessAnswer,
  pacedExplorer,
  RATING_BANDS,
  recordedCounts,
  SPEEDS,
} from '@/lichess/explorer';
import type { MoveCounts } from '@/opportunity/walk';

import { answerStore, type Stored } from './answerStore';
import { pool } from './convert/ask';
import { linesTo, played } from './lessonWalk';
import { lichessFetch } from './lichessFetch';
import { shareRunning } from './shareRunning';

/** What the explorer answered for a position in one band. */
export interface ExplorerAnswer {
  readonly counts: MoveCounts;
  /** The games reaching the position: the explorer's own count, which also counts games that ended there. */
  readonly total: number;
}

/** The explorer for one position and band. */
export type Explorer = (key: PositionKey, band: number) => Promise<ExplorerAnswer>;

/** `explorer`'s answers at `key`, one per rating band. */
export async function bandAnswers(explorer: Explorer, key: PositionKey): Promise<ExplorerAnswer[]> {
  const answers: ExplorerAnswer[] = [];
  for (const band of RATING_BANDS) answers.push(await explorer(key, band));
  return answers;
}

/** The settings an explorer answer was asked under: the speeds the app counts. */
export const EXPLORER_SETTINGS = SPEEDS.join('-');

/**
 * Which questions an explorer takes to lichess: `none` answers from the store
 * alone, a question it lacks counting no games; `missing` asks what the store
 * lacks.
 */
type ExplorerOptions = ExplorerSettings &
  (
    | { readonly asks: 'none' }
    | {
        readonly asks: 'missing';
        /**
         * An ISO 8601 time: a stored answer lichess gave before it counts as
         * missing, so a refresh stopped partway resumes where it stopped when
         * given the same time.
         */
        readonly askAgainBefore?: string;
      }
  );

interface ExplorerSettings {
  readonly token?: string;
  /**
   * Where the store of explorer answers (./answerStore.ts, keyed
   * `<band> <position>`) lives, read before lichess is asked and kept as
   * answers arrive (default: the committed one).
   */
  readonly root?: string;
  /** The time now, ISO 8601 (default: the clock's). */
  readonly now?: () => string;
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface LichessExplorer {
  readonly ask: Explorer;
  /**
   * `ask` for a question whose answer the lesson shows nowhere: a scout's,
   * fetching ahead of a run, or one that checks a note's claim. It is left out
   * of `sources`.
   */
  readonly prefetch: Explorer;
  /** Where the answers given so far came from: the dates lichess gave them, and how many questions had none. */
  readonly sources: () => Omit<PopularitySources, 'maia'>;
}

/** What an explorer under `asks: 'none'` gives for a question the store lacks: no games. */
const UNANSWERED: LichessAnswer = { counts: {}, total: 0 };

/**
 * The lichess explorer, answering from its store first. The store keeps
 * lichess's own UCI (castling as the king taking its rook, `e1h1`); answers
 * use the lesson's (`e1g1`). A position asked for while lichess is being
 * asked about it waits for that answer.
 */
export function lichessExplorer(options: ExplorerOptions): LichessExplorer {
  const {
    token,
    root,
    now = () => new Date().toISOString(),
    fetch: get = fetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  const offline = options.asks === 'none';
  const askAgainBefore = options.asks === 'missing' ? options.askAgainBefore : undefined;
  const store = answerStore<LichessAnswer>('explorer', EXPLORER_SETTINGS, root);
  /** The dates of the earliest and the latest answer given. */
  let from: string | undefined;
  let to: string | undefined;
  const unanswered = new Set<string>();
  const askLichess = pacedExplorer({
    fetch: lichessFetch({ fetch: get, sleep, answer429: true }),
    sleep,
  });
  const asking = shareRunning<Stored<LichessAnswer>>();
  const fetched = (id: string, key: PositionKey, band: number) =>
    asking(id, async () => store.add(id, await askLichess(key, band, token), now()));
  /** The stored answer to `id`, unless a refresh asks it again. */
  const storedAnswer = (id: string) => {
    const stored = store.get(id);
    return stored && !(askAgainBefore && stored.at < askAgainBefore) ? stored : undefined;
  };
  /** The answer; where `recorded`, it counts in `sources` (unanswered, or its date). */
  const answer = async (key: PositionKey, band: number, recorded: boolean) => {
    const id = `${band} ${key}`;
    const stored = storedAnswer(id);
    if (!stored && offline) {
      if (recorded) unanswered.add(id);
      return UNANSWERED;
    }
    const { at, value } = stored ?? (await fetched(id, key, band));
    if (recorded) {
      const date = at.slice(0, 10);
      if (!from || date < from) from = date;
      if (!to || date > to) to = date;
    }
    return { counts: recordedCounts(key, value.counts), total: value.total };
  };
  return {
    ask: (key, band) => answer(key, band, true),
    prefetch: (key, band) => answer(key, band, false),
    sources: () => ({
      ...(from && to && { answered: { from, to } }),
      unanswered: unanswered.size,
    }),
  };
}

/**
 * `lesson` with games per band for the moves of each position where the side
 * to move has a choice, and of each of the opponent's positions with one
 * reply: the opponent's first, nearest the start first, then the learner's.
 * Where it asks, it replaces the counts already in `lesson` and writes the
 * games reaching the position (`LessonPosition.games`); elsewhere it keeps
 * what `lesson` has (`addPathCounts` measures the line each find's mark
 * plays), so a learner's position without a choice has counts only where
 * that step wrote them.
 * `sources` says where the shares came from; it is asked once the crawl is done.
 *
 * A band is not asked about where every move into the position, as far as
 * the counts on the way tell, brings fewer games than its floor: one where
 * the side to move has a choice, since its counts order the guide's moves,
 * and `MIN_GAMES` at an opponent's position with one reply, whose count
 * serves only that reply's share, which Maia's estimate takes where fewer
 * games reach it (`withEstimates`). Such a band counts 0 games there.
 * (Two move orders could together bring enough, a transposition from outside
 * the guide could reach it with more, and a move into it from a position
 * later in the crawl is not seen in time.)
 */
export async function addPopularity(
  lesson: Lesson,
  explorer: Explorer,
  sources: () => PopularitySources,
  onProgress?: (asked: number) => void,
): Promise<Lesson> {
  const start = positionKey(parsePosition(lesson.start)!);
  const order = byDistance(lesson, start);
  /** The explorer's answers at each position asked about, by band: none for a band not asked. */
  const counts = new Map<PositionKey, readonly (ExplorerAnswer | undefined)[]>();
  let asked = 0;
  /** Asks about each position whose `floor` (the fewest games a band must bring to be asked) is set. */
  const crawl = async (floor: (key: PositionKey) => number | undefined) => {
    /**
     * Per band, the games reaching each position as the crawl judges them:
     * the most any one move into it has shown (the plan's Minimum games
     * rule, as the finder's walk judges thin). Unbounded at the start; a
     * position the crawl doesn't count passes its own on to its moves.
     */
    const reaching = new Map([[start, UNBOUNDED]]);
    for (const [key, next] of order) {
      const moves = lesson.positions[key].moves;
      // The position that first led here comes earlier in `order`, so this one has an entry.
      const here = reaching.get(key)!;
      const least = floor(key);
      if (least !== undefined && !counts.has(key)) {
        const answers: (ExplorerAnswer | undefined)[] = [];
        for (const [i, band] of RATING_BANDS.entries())
          answers.push(here[i] >= least ? await explorer(key, band) : undefined);
        counts.set(key, answers);
        onProgress?.(++asked);
      }
      const answers = counts.get(key);
      // next[m] is the position moves[m] leads to.
      next.forEach((after, m) => {
        const via = here.map((most, i) => {
          const answer = answers?.[i];
          return answer ? (answer.counts[moves[m].uci] ?? 0) : most;
        });
        const recorded = reaching.get(after);
        reaching.set(after, recorded ? recorded.map((was, i) => Math.max(was, via[i])) : via);
      });
    }
  };
  const floor = (key: PositionKey) => {
    if (!countedByPopularity(lesson, key)) return undefined;
    return hasChoice(lesson.positions[key]) ? ONE_GAME : MIN_GAMES;
  };
  await crawl((key) => (learnerToMove(lesson, key) ? undefined : floor(key)));
  await crawl((key) => (learnerToMove(lesson, key) ? floor(key) : undefined));
  return {
    ...lesson,
    popularity: { ratingBands: RATING_BANDS, speeds: SPEEDS, ...sources() },
    positions: Object.fromEntries(
      Object.entries(lesson.positions).map(([key, entry]) => {
        const answers = counts.get(key);
        return [key, answers ? withCounts(entry, measured(entry.moves, answers)) : entry];
      }),
    ),
  };
}

/**
 * Whether `addPopularity` counts the position at `key` afresh, in the bands
 * enough games reach: each of the opponent's positions with a reply, and
 * each of the learner's with a choice.
 */
export function countedByPopularity(lesson: Lesson, key: PositionKey): boolean {
  const entry = lesson.positions[key];
  return learnerToMove(lesson, key) ? hasChoice(entry) : entry.moves.length > 0;
}

const learnerToMove = (lesson: Lesson, key: PositionKey) =>
  parsePositionKey(key)!.turn === lesson.side;

/** Whether the side to move at `entry` has a choice of the guide's moves. */
const hasChoice = (entry: LessonPosition) => entry.moves.length > 1;

/** The floor where the side to move has a choice: asked wherever any game can get there. */
const ONE_GAME = 1;
const UNBOUNDED: readonly number[] = RATING_BANDS.map(() => Infinity);

/** Maia's shares, by move, at a rating band (`maiaForBand`) after a line of moves from the lesson's start. */
export type BandShares = (line: readonly Uci[], band: number) => Readonly<Record<Uci, number>>;

/**
 * `lesson` with Maia's share of each move (`LessonMove.estimate`, from
 * `shares` in every band) exactly at the positions fewer than `MIN_GAMES` of
 * some band's games reach (`LessonPosition.games`), and none elsewhere.
 * Maia reads the line of guide moves into the position that `linesTo` finds.
 */
export function withEstimates(lesson: Lesson, shares: BandShares): Lesson {
  const bands = lesson.popularity?.ratingBands ?? [];
  const lines = linesTo(lesson);
  const estimated = (key: PositionKey, entry: LessonPosition): LessonPosition => {
    if (thinInSomeBand(entry)) {
      const each = bands.map((band) => shares(lines.get(key)!.line, band));
      const estimate = (uci: Uci) => each.map((band) => thousandths(band[uci] ?? 0));
      return {
        ...entry,
        moves: entry.moves.map((move) => ({ ...move, estimate: estimate(move.uci) })),
      };
    }
    if (!entry.moves.some((move) => move.estimate)) return entry;
    return { ...entry, moves: entry.moves.map(({ estimate: _, ...move }) => move) };
  };
  return {
    ...lesson,
    positions: Object.fromEntries(
      Object.entries(lesson.positions).map(([key, entry]) => [key, estimated(key, entry)]),
    ),
  };
}

/**
 * `withEstimates` with shares that `shares` answers in time, at most `limit`
 * asked at once: for Maia's threads, which wait their turn at the CPU gate
 * and would otherwise hold every question's input while they wait.
 */
export async function withEstimatesFrom(
  lesson: Lesson,
  shares: (line: readonly Uci[], band: number) => Promise<Readonly<Record<Uci, number>>>,
  limit: number,
): Promise<Lesson> {
  const asked = new Map<string, { line: readonly Uci[]; band: number }>();
  const id = (line: readonly Uci[], band: number) => [band, ...line].join(' ');
  withEstimates(lesson, (line, band) => {
    asked.set(id(line, band), { line, band });
    return {};
  });
  const answers = new Map<string, Readonly<Record<Uci, number>>>();
  await pool([...asked], limit, async ([key, { line, band }]) => {
    answers.set(key, await shares(line, band));
  });
  return withEstimates(lesson, (line, band) => answers.get(id(line, band))!);
}

/** What the explorer said about one position: games per move (one count per band, as `moves`), and reaching it. */
interface Measured {
  readonly moves: readonly (readonly number[])[];
  readonly total: readonly number[];
}

/**
 * `moves`' games per band from `answers`, one per band (undefined for a band
 * not asked, which counts 0), and the games reaching the position.
 */
function measured(
  moves: readonly LessonMove[],
  answers: readonly (ExplorerAnswer | undefined)[],
): Measured {
  return {
    moves: moves.map((move) => answers.map((answer) => answer?.counts[move.uci] ?? 0)),
    total: answers.map((answer) => answer?.total ?? 0),
  };
}

/** Whether `entry` carries lichess counts (`withCounts` writes them): on the position or on a move. */
const isCounted = (entry: LessonPosition): boolean =>
  entry.games !== undefined || entry.moves.some((move) => move.games !== undefined);

/** The keys of the positions in `positions` that carry lichess counts (`isCounted`). */
export const countedKeys = (positions: Lesson['positions']): string[] =>
  Object.keys(positions).filter((key) => isCounted(positions[key]));

/** `entry` with the games `games` measured, replacing any it had. */
const withCounts = (entry: LessonPosition, { moves, total }: Measured): LessonPosition => ({
  ...entry,
  moves: entry.moves.map((move, m) => ({ ...move, games: moves[m] })),
  games: total,
});

/** The guide's positions, nearest `start` first, each with the positions its moves lead to. */
function byDistance(lesson: Lesson, start: PositionKey): Map<PositionKey, PositionKey[]> {
  const order = new Map<PositionKey, PositionKey[]>([[start, []]]);
  // A Map's iteration visits the entries added during it, in order.
  for (const [key, next] of order) {
    const pos = parsePositionKey(key)!;
    for (const move of lesson.positions[key].moves) {
      const after = positionKey(played(pos, move.uci));
      next.push(after);
      if (after in lesson.positions && !order.has(after)) order.set(after, []);
    }
  }
  return order;
}

/**
 * `lesson` with the counts of the positions at `keys` measured afresh: each
 * move's games and the games reaching the position, per band, from one
 * explorer answer each. Example: the positions on a
 * find's path, which popularity doesn't ask about where the guide offers no
 * choice.
 */
export async function recount(
  lesson: Lesson,
  keys: Iterable<PositionKey>,
  explorer: Explorer,
): Promise<Lesson> {
  const positions = { ...lesson.positions };
  for (const key of keys) {
    const answers = await bandAnswers(explorer, key);
    positions[key] = withCounts(positions[key], measured(positions[key].moves, answers));
  }
  return { ...lesson, positions };
}
