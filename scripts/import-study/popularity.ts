/**
 * How often lichess players make each guide move, per rating band, from the
 * lichess opening explorer (`src/lichess/explorer.ts`), keeping its answers
 * in the lesson's answers file.
 */

import { parsePosition, parsePositionKey, positionKey } from '@/game/replay';
import type { Lesson, LessonMove, LessonPosition, PositionKey, Uci } from '@/lesson/lesson';
import { thousandths } from '@/lesson/finds';
import { MIN_GAMES, thinInSomeBand } from '@/lesson/share';
import {
  type LichessCounts,
  pacedExplorer,
  RATING_BANDS,
  recordedCounts,
  SPEEDS,
} from '@/lichess/explorer';
import type { MoveCounts } from '@/opportunity/walk';

import { linesTo } from './engineCheck';
import { answersFile } from './jsonLines';
import { lichessFetch } from './lichessFetch';
import { shareRunning } from './shareRunning';
import { played } from './study';

export type { MoveCounts };

/** What the explorer answered for a position in one band. */
export interface ExplorerAnswer {
  readonly counts: MoveCounts;
  /** The games reaching the position: the explorer's own count, which also counts games that ended there. */
  readonly total: number;
}

/** The explorer for one position and band. */
export type Explorer = (key: PositionKey, band: number) => Promise<ExplorerAnswer>;

interface ExplorerOptions {
  readonly token?: string;
  /**
   * The lesson's committed answers file, read before lichess is asked and
   * appended to as answers arrive, so a stopped crawl resumes where it left off.
   */
  readonly cacheFile: string;
  /**
   * Another step's answers file, read (unless `fresh`) when `cacheFile`
   * lacks an answer and before lichess is asked: an answer there with its
   * total is copied into `cacheFile`, so a rerun reads it there.
   */
  readonly fallbackFile?: string;
  /** Ask lichess again about everything, replacing the file's answers once saved. */
  readonly fresh?: boolean;
  /** The date an answer lichess gives now is stamped with (default: today, UTC). */
  readonly today?: string;
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
}

/**
 * An answers file row: what the explorer answered for `<band> <position>`, on
 * which date, and the games reaching the position (rows from before totals
 * were kept have none).
 */
type ExplorerRow = readonly [id: string, counts: LichessCounts, date: string, total?: number];

export interface LichessExplorer {
  readonly ask: Explorer;
  /** When the counts asked for so far were fetched: the latest of their dates, or `today`. */
  readonly answeredOn: () => string;
  /** Rewrites the answers file with only the answers asked for. */
  readonly saveUsed: () => void;
}

/** An answers file row with the games reaching its position. */
type TotalRow = readonly [id: string, counts: LichessCounts, date: string, total: number];

/** Whether `row` records the total games reaching its position; rows written before totals were kept lack it. */
const hasTotal = (row: ExplorerRow): row is TotalRow => row[3] !== undefined;

/**
 * The lichess explorer, answering from `cacheFile` first, then from `fallbackFile`.
 * The files keep lichess's own UCI (castling as the king taking its rook,
 * `e1h1`); answers use the lesson's (`e1g1`). A position asked for while
 * lichess is being asked about it waits for that answer.
 */
export function lichessExplorer({
  token,
  cacheFile,
  fallbackFile,
  fresh = false,
  today = new Date().toISOString().slice(0, 10),
  fetch: get = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: ExplorerOptions): LichessExplorer {
  const cache = answersFile<ExplorerRow>(
    cacheFile,
    ([id]) => id,
    () => !fresh,
  );
  const fallback =
    fallbackFile && !fresh
      ? answersFile<ExplorerRow>(
          fallbackFile,
          ([id]) => id,
          () => true,
        )
      : undefined;
  let answeredOn: string | undefined;
  const askLichess = pacedExplorer({
    fetch: lichessFetch({ fetch: get, sleep, answer429: true }),
    sleep,
  });
  // A cached answer from before totals were kept is asked again, so every answer has its total.
  const ask: Explorer = async (key, band) => {
    const id = `${band} ${key}`;
    const cached = cache.get(id);
    const [, counts, date, total] =
      cached && hasTotal(cached) ? cached : await fetched(id, key, band);
    if (!answeredOn || date > answeredOn) answeredOn = date;
    return { counts: recordedCounts(key, counts), total };
  };
  const asking = shareRunning<TotalRow>();
  const fetched = (id: string, key: PositionKey, band: number): Promise<TotalRow> => {
    const known = fallback?.get(id);
    if (known && hasTotal(known)) {
      cache.add(known);
      return Promise.resolve(known);
    }
    return asking(id, async () => {
      const { counts, total } = await askLichess(key, band, token);
      const row: TotalRow = [id, counts, today, total];
      cache.add(row);
      return row;
    });
  };
  return {
    ask,
    answeredOn: () => answeredOn ?? today,
    saveUsed: cache.saveUsed,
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
 * `date` says when the counts were fetched; it is asked once the crawl is done.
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
  date: () => string,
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
  const learners = (key: PositionKey) => learnerToMove(lesson, key);
  await crawl((key) => (learners(key) ? undefined : floor(key)));
  await crawl((key) => (learners(key) ? floor(key) : undefined));
  return {
    ...lesson,
    popularity: { ratingBands: RATING_BANDS, speeds: SPEEDS, date: date() },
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

/** What the explorer said about one position: games per move (one count per band, as `moves`), and reaching it. */
interface Measured {
  readonly moves: readonly (readonly number[])[];
  readonly total: readonly number[];
}

/**
 * `moves`' games per band from `answers`, one per band (undefined for a band
 * not asked, which counts 0), and the games reaching the position.
 */
export function measured(
  moves: readonly LessonMove[],
  answers: readonly (ExplorerAnswer | undefined)[],
): Measured {
  return {
    moves: moves.map((move) => answers.map((answer) => answer?.counts[move.uci] ?? 0)),
    total: answers.map((answer) => answer?.total ?? 0),
  };
}

/** Whether `entry` carries lichess counts (`withCounts` writes them): on the position or on a move. */
export const isCounted = (entry: LessonPosition): boolean =>
  entry.games !== undefined || entry.moves.some((move) => move.games !== undefined);

/** `entry` with the games `games` measured, replacing any it had. */
export const withCounts = (entry: LessonPosition, { moves, total }: Measured): LessonPosition => ({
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
    const answers = [];
    for (const band of RATING_BANDS) answers.push(await explorer(key, band));
    positions[key] = withCounts(positions[key], measured(positions[key].moves, answers));
  }
  return { ...lesson, positions };
}
