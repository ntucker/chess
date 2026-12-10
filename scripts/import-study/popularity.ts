/**
 * How often lichess players make each guide move, per rating band, from the
 * lichess opening explorer (`src/lichess/explorer.ts`), keeping its answers
 * in the lesson's answers file.
 */

import { parsePosition, parsePositionKey, positionKey } from '@/game/replay';
import type { Lesson, LessonMove, LessonPosition, PositionKey, Uci } from '@/lesson/lesson';
import { thousandths } from '@/lesson/finds';
import { MIN_GAMES, thinBy } from '@/lesson/share';
import {
  type LichessCounts,
  pacedExplorer,
  RATING_BANDS,
  recordedCounts,
  SPEEDS,
} from '@/lichess/explorer';
import type { MoveCounts } from '@/opportunity/walk';

import { answersFile } from './jsonLines';
import { lichessFetch } from './lichessFetch';
import { shareRunning } from './shareRunning';
import { played } from './study';

export type { MoveCounts };

/** What the explorer answered for a position in one band. */
export interface ExplorerAnswer {
  readonly counts: MoveCounts;
  /**
   * The games reaching the position: the explorer's own count, which also
   * counts games that ended there. Absent where the cached answer predates
   * totals: unknown, never 0 or the sum of `counts`.
   */
  readonly total?: number;
}

/**
 * The explorer for one position and band. With `total`, a cached answer
 * without one is asked again, so the answer has it.
 */
export type Explorer = (
  key: PositionKey,
  band: number,
  options?: { readonly total?: boolean },
) => Promise<ExplorerAnswer>;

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

/** Whether `row` records the total games reaching its position; rows written before totals were kept lack it. */
const hasTotal = (row: ExplorerRow) => row[3] !== undefined;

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
  const ask: Explorer = async (key, band, { total: needed = false } = {}) => {
    const id = `${band} ${key}`;
    const cached = cache.get(id);
    const [, counts, date, total] =
      cached && (!needed || hasTotal(cached)) ? cached : await fetched(id, key, band);
    if (!answeredOn || date > answeredOn) answeredOn = date;
    return { counts: recordedCounts(key, counts), ...(total !== undefined && { total }) };
  };
  const asking = shareRunning<ExplorerRow>();
  const fetched = (id: string, key: PositionKey, band: number): Promise<ExplorerRow> => {
    const known = fallback?.get(id);
    if (known && hasTotal(known)) {
      cache.add(known);
      return Promise.resolve(known);
    }
    return asking(id, async () => {
      const { counts, total } = await askLichess(key, band, token);
      const row: ExplorerRow = [id, counts, today, total];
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
 * games reaching the position (`LessonPosition.games`), asking again where a
 * cached answer predates totals; elsewhere it keeps what `lesson` has
 * (`addPathCounts` measures the line each find's mark plays), so a learner's
 * position without a choice has counts only where that step wrote them.
 * `date` says when the counts were fetched; it is asked once the crawl is done.
 *
 * A band is not asked about where fewer games than its floor can reach the
 * position, as far as the counts on the way tell: one where the side to move
 * has a choice, since its counts order the guide's moves, and `MIN_GAMES`
 * at an opponent's position with one reply, whose count serves only that
 * reply's share, which Maia's estimate takes where fewer games reach it
 * (`withEstimates`). Such a band counts 0 games there. (A transposition from
 * outside the guide could in theory reach it with more, and a move into it
 * from a position later in the crawl is not seen in time.)
 */
export async function addPopularity(
  lesson: Lesson,
  explorer: Explorer,
  date: () => string,
  onProgress?: (asked: number) => void,
): Promise<Lesson> {
  const start = positionKey(parsePosition(lesson.start)!);
  const order = byDistance(lesson, start);
  const counts = new Map<PositionKey, Asked>();
  let asked = 0;
  const crawl = async (floor: (key: PositionKey) => number | undefined) => {
    /**
     * Per band, the most games that can reach each position, as far as the
     * counts so far tell: unbounded below a position the crawl doesn't count.
     */
    const reaching = new Map([[start, UNBOUNDED]]);
    for (const [key, { next }] of order) {
      const moves = lesson.positions[key].moves;
      // The position that first led here comes earlier in `order`, so this one has an entry.
      const here = reaching.get(key)!;
      const least = floor(key);
      if (least !== undefined && !counts.has(key)) {
        const answers: (ExplorerAnswer | undefined)[] = [];
        for (const [i, band] of RATING_BANDS.entries())
          answers.push(here[i] >= least ? await explorer(key, band, { total: true }) : undefined);
        counts.set(key, { ...measured(moves, answers), bands: answers.map(Boolean) });
        onProgress?.(++asked);
      }
      const known = counts.get(key);
      // next[m] is the position moves[m] leads to.
      next.forEach((after, m) => {
        const via = here.map((most, i) => (known?.bands[i] ? known.moves[m][i] : most));
        const recorded = reaching.get(after);
        reaching.set(after, recorded ? recorded.map((was, i) => Math.max(was, via[i])) : via);
      });
    }
  };
  const choice = (key: PositionKey) => lesson.positions[key].moves.length > 1;
  const learnerToMove = (key: PositionKey) => parsePositionKey(key)!.turn === lesson.side;
  await crawl((key) => (learnerToMove(key) ? undefined : choice(key) ? REACHED : MIN_GAMES));
  await crawl((key) => (learnerToMove(key) && choice(key) ? REACHED : undefined));
  return {
    ...lesson,
    popularity: { ratingBands: RATING_BANDS, speeds: SPEEDS, date: date() },
    positions: Object.fromEntries(
      Object.entries(lesson.positions).map(([key, entry]) => {
        const games = counts.get(key);
        return [key, games ? withCounts(entry, games) : entry];
      }),
    ),
  };
}

/** A band reaches a position where one of its games can. */
const REACHED = 1;
const UNBOUNDED: readonly number[] = RATING_BANDS.map(() => Infinity);

/** What `addPopularity` measured at a position, and in which bands it asked. */
interface Asked extends Measured {
  readonly bands: readonly boolean[];
}

/** Maia's shares, by move, at a rating band (`maiaForBand`) after a line of moves from the lesson's start. */
export type BandShares = (line: readonly Uci[], band: number) => Readonly<Record<Uci, number>>;

/**
 * `lesson` with Maia's share of each move (`LessonMove.estimate`, from
 * `shares` in every band) exactly at the positions fewer than `MIN_GAMES` of
 * some band's games reach (`LessonPosition.games`), and none elsewhere.
 * Maia reads the line of guide moves into the position with the fewest moves.
 */
export function withEstimates(lesson: Lesson, shares: BandShares): Lesson {
  const bands = lesson.popularity?.ratingBands ?? [];
  const lines = byDistance(lesson, positionKey(parsePosition(lesson.start)!));
  const estimated = (key: PositionKey, entry: LessonPosition): LessonPosition => {
    const thin = entry.games?.some(thinBy) ?? false;
    const { line } = lines.get(key)!;
    const each = thin ? bands.map((band) => shares(line, band)) : [];
    return {
      ...entry,
      moves: entry.moves.map(({ estimate: _, ...move }) =>
        thin ? { ...move, estimate: each.map((band) => thousandths(band[move.uci] ?? 0)) } : move,
      ),
    };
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
  readonly total?: readonly number[];
}

/**
 * `moves`' games per band from `answers`, one per band (undefined for a band
 * not asked, which counts 0), and the games reaching the position where every
 * answer asked has its total.
 */
export function measured(
  moves: readonly LessonMove[],
  answers: readonly (ExplorerAnswer | undefined)[],
): Measured {
  const totals = answers.map((answer) => (answer ? answer.total : 0));
  return {
    moves: moves.map((move) => answers.map((answer) => answer?.counts[move.uci] ?? 0)),
    ...(totals.every((total) => total !== undefined) && { total: totals }),
  };
}

/** Whether `entry` carries lichess counts (`withCounts` writes them): on the position or on a move. */
export const isCounted = (entry: LessonPosition): boolean =>
  entry.games !== undefined || entry.moves.some((move) => move.games !== undefined);

/** `entry` with the games `games` measured, replacing any it had: none reaching it where `games` has no total. */
export function withCounts(entry: LessonPosition, { moves, total }: Measured): LessonPosition {
  const { games: _, ...rest } = entry;
  return {
    ...rest,
    moves: entry.moves.map((move, m) => ({ ...move, games: moves[m] })),
    ...(total && { games: total }),
  };
}

/**
 * The guide's positions, nearest `start` first, each with the positions its
 * moves lead to (`next`, in the order of its moves) and a line of guide
 * moves from `start` into it, one of the fewest.
 */
function byDistance(
  lesson: Lesson,
  start: PositionKey,
): Map<PositionKey, { readonly next: PositionKey[]; readonly line: readonly Uci[] }> {
  const order = new Map([[start, { next: [] as PositionKey[], line: [] as readonly Uci[] }]]);
  // A Map's iteration visits the entries added during it, in order.
  for (const [key, { next, line }] of order) {
    const pos = parsePositionKey(key)!;
    for (const move of lesson.positions[key].moves) {
      const after = positionKey(played(pos, move.uci));
      next.push(after);
      if (after in lesson.positions && !order.has(after))
        order.set(after, { next: [], line: [...line, move.uci] });
    }
  }
  return order;
}

/**
 * `lesson` with the counts of the positions at `keys` measured afresh: each
 * move's games and the games reaching the position, per band, from one
 * explorer answer each (asked with its total). Example: the positions on a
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
    for (const band of RATING_BANDS) answers.push(await explorer(key, band, { total: true }));
    positions[key] = withCounts(positions[key], measured(positions[key].moves, answers));
  }
  return { ...lesson, positions };
}
