/**
 * How often lichess players make each guide move, per rating band, from the
 * lichess opening explorer (`src/lichess/explorer.ts`), keeping its answers
 * in the store every lesson shares (./answerStore.ts).
 */

import { parsePosition, parsePositionKey, positionKey } from '@/game/replay';
import type { Lesson, LessonMove, LessonPosition, PositionKey } from '@/lesson/lesson';
import {
  type LichessAnswer,
  pacedExplorer,
  RATING_BANDS,
  recordedCounts,
  SPEEDS,
} from '@/lichess/explorer';
import type { MoveCounts } from '@/opportunity/walk';

import { answerStore, type Stored } from './answerStore';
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

/**
 * What the explorer answered for one band and position, as the store keeps
 * it: lichess's answer, without the total on answers from before totals were kept.
 */
export type StoredLichessAnswer = Omit<LichessAnswer, 'total'> & { readonly total?: number };

/** The settings an explorer answer was asked under: the speeds the app counts. */
export const EXPLORER_SETTINGS = SPEEDS.join('-');

interface ExplorerOptions {
  readonly token?: string;
  /**
   * Where the store of explorer answers (./answerStore.ts, keyed
   * `<band> <position>`) lives, read before lichess is asked and kept as
   * answers arrive (default: the committed one).
   */
  readonly root?: string;
  /** Ask lichess again about everything asked for; the new answers replace the store's. */
  readonly refresh?: boolean;
  /** The time now, ISO 8601 (default: the clock's). */
  readonly now?: () => string;
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface LichessExplorer {
  readonly ask: Explorer;
  /** When the counts asked for so far were fetched: the latest of their dates, or today. */
  readonly answeredOn: () => string;
}

const ALL_BANDS: readonly boolean[] = RATING_BANDS.map(() => true);
const NO_BANDS: readonly boolean[] = RATING_BANDS.map(() => false);

/**
 * The lichess explorer, answering from its store first. The store keeps
 * lichess's own UCI (castling as the king taking its rook, `e1h1`); answers
 * use the lesson's (`e1g1`). A position asked for while lichess is being
 * asked about it waits for that answer.
 */
export function lichessExplorer({
  token,
  root,
  refresh = false,
  now = () => new Date().toISOString(),
  fetch: get = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: ExplorerOptions): LichessExplorer {
  const store = answerStore<StoredLichessAnswer>('explorer', EXPLORER_SETTINGS, root);
  let answeredOn: string | undefined;
  const askLichess = pacedExplorer({
    fetch: lichessFetch({ fetch: get, sleep, answer429: true }),
    sleep,
  });
  // A refresh asks each question once, then reads what it got.
  const refreshed = new Set<string>();
  const asking = shareRunning<Stored<StoredLichessAnswer>>();
  const fetched = (id: string, key: PositionKey, band: number) =>
    asking(id, async () => {
      const answer = await askLichess(key, band, token);
      refreshed.add(id);
      return store.add(id, answer, now());
    });
  const ask: Explorer = async (key, band, { total: needed = false } = {}) => {
    const id = `${band} ${key}`;
    const stored = refresh && !refreshed.has(id) ? undefined : store.get(id);
    const {
      at,
      value: { counts, total },
    } =
      stored && (!needed || stored.value.total !== undefined)
        ? stored
        : await fetched(id, key, band);
    const date = at.slice(0, 10);
    if (!answeredOn || date > answeredOn) answeredOn = date;
    return { counts: recordedCounts(key, counts), ...(total !== undefined && { total }) };
  };
  return { ask, answeredOn: () => answeredOn ?? now().slice(0, 10) };
}

/**
 * `lesson` with games per band for the moves of each position where the side
 * to move has a choice: the opponent's first, nearest the start first, then
 * the learner's. Where it asks, it replaces the counts already in `lesson`
 * and writes the games reaching the position (`LessonPosition.games`) from
 * the same answers, or none where an answer predates totals; elsewhere it
 * keeps what `lesson` has (`addPathCounts` measures the line each find's mark plays), so a
 * position without a choice has counts only where that step wrote them.
 * `date` says when the counts were fetched; it is asked once the crawl is done.
 *
 * A band is not asked about where no game can reach the position, because
 * every move into it counted 0 games there, or left a position no game
 * reaches: its moves count 0 there. (A transposition from outside the guide
 * could in theory reach it, and a move into it from a position later in the
 * crawl is not seen in time.)
 */
export async function addPopularity(
  lesson: Lesson,
  explorer: Explorer,
  date: () => string,
  onProgress?: (asked: number) => void,
): Promise<Lesson> {
  const start = positionKey(parsePosition(lesson.start)!);
  const order = byDistance(lesson, start);
  const counts = new Map<PositionKey, Measured>();
  let asked = 0;
  const crawl = async (wanted: (key: PositionKey) => boolean) => {
    /** Per band, whether some game can reach each position, as far as the counts so far tell. */
    const reached = new Map([[start, ALL_BANDS]]);
    for (const [key, next] of order) {
      const moves = lesson.positions[key].moves;
      // The position that first led here comes earlier in `order`, so this one has an entry.
      const here = reached.get(key)!;
      if (wanted(key) && !counts.has(key)) {
        const answers: (ExplorerAnswer | undefined)[] = [];
        for (const [i, band] of RATING_BANDS.entries())
          answers.push(here[i] ? await explorer(key, band) : undefined);
        counts.set(key, measured(moves, answers));
        onProgress?.(++asked);
      }
      const games = counts.get(key)?.moves;
      // next[m] is the position moves[m] leads to.
      next.forEach((after, m) => {
        // Unmeasured moves (no counts) are assumed played.
        const recorded = reached.get(after) ?? NO_BANDS;
        reached.set(
          after,
          recorded.map((was, i) => was || (here[i] && games?.[m][i] !== 0)),
        );
      });
    }
  };
  const choice = (key: PositionKey) => lesson.positions[key].moves.length > 1;
  const learnerToMove = (key: PositionKey) => parsePositionKey(key)!.turn === lesson.side;
  await crawl((key) => choice(key) && !learnerToMove(key));
  await crawl((key) => choice(key) && learnerToMove(key));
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

/** The keys of the positions in `positions` that carry lichess counts (`isCounted`). */
export const countedKeys = (positions: Lesson['positions']): string[] =>
  Object.keys(positions).filter((key) => isCounted(positions[key]));

/** `entry` with the games `games` measured, replacing any it had: none reaching it where `games` has no total. */
export function withCounts(entry: LessonPosition, { moves, total }: Measured): LessonPosition {
  const { games: _, ...rest } = entry;
  return {
    ...rest,
    moves: entry.moves.map((move, m) => ({ ...move, games: moves[m] })),
    ...(total && { games: total }),
  };
}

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
