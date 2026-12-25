/**
 * The lichess opening explorer (https://explorer.lichess.ovh), which the
 * importer and the app both ask. It refuses requests without a lichess token,
 * and lichess asks for one request at a time and a full minute's pause after
 * a 429.
 */

import { parsePositionKey, recordedMove } from '@/game/replay';
import type { PositionKey } from '@/lesson/lesson';
import type { MoveCounts } from '@/opportunity/walk';

/** The explorer's bands the app reads (see `ratingBandIndex`), each one of its rating groups (`bandRatings`). */
export const RATING_BANDS = [1000, 1200, 1400, 1600, 1800];
/** The explorer's rating groups, each of which counts ratings up to the next's. */
const RATING_GROUPS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500];

/** The ratings the explorer's band `band` counts, in words: "1400–1599", "1800–1999", or "2500 and up". */
export function bandRatings(band: number): string {
  const next = RATING_GROUPS.find((group) => group > band);
  return next === undefined ? `${band} and up` : `${band}–${next - 1}`;
}

/** Bullet games are left out: they are played too fast to say what players choose. */
export const SPEEDS = ['blitz', 'rapid', 'classical'];

/** Games per move as lichess writes moves (castling as the king taking its rook, `e1h1`). */
export type LichessCounts = Readonly<Record<string, number>>;

/** What lichess answered for a position in one band, its moves as lichess writes them. */
export interface LichessAnswer {
  readonly counts: LichessCounts;
  /** The games reaching the position: the explorer's own count, which also counts games that ended there. */
  readonly total: number;
}

/**
 * Asks the explorer about the position `key` in `band`, with the user's
 * `token`. A question in a `lane` gives way to a newer one in the same lane
 * if it hasn't been sent by then (`Superseded`).
 */
export type AskLichess = (
  key: PositionKey,
  band: number,
  token?: string,
  lane?: string,
) => Promise<LichessAnswer>;

/** The most moves the explorer lists for a position: more than any guide position has. */
const MAX_MOVES = 100;
/** Measured: one request every 2.5 s draws no 429s (about 24 a minute); faster ones do. */
export const REQUEST_INTERVAL_MS = 2_500;
/** How long a lane's question waits before it may go: a move and the reply to it ask only where the board rests. */
export const LANE_SETTLE_MS = 600;
/** lichess asks for a full minute's pause after a 429. */
export const RETRY_AFTER_MS = 60_000;

interface Options {
  readonly fetch?: typeof fetch;
  readonly sleep?: (ms: number) => Promise<void>;
}

/** The explorer refused a request: `status` 401 means the token is no longer good. */
export class ExplorerRefusal extends Error {
  constructor(
    readonly status: number,
    asked: string,
  ) {
    super(`Explorer answered ${status} for ${asked}`);
  }
}

/** A newer question in its lane (`AskLichess`) took its place before it was sent. */
export class Superseded extends Error {
  constructor(asked: string) {
    super(`A newer question took the place of ${asked}`);
  }
}

/**
 * The explorer, one request at a time however many ask at once: each waits
 * for the answer to the one before, and goes `REQUEST_INTERVAL_MS` after it
 * went. After a 429 every request waits a minute, and the refused one is
 * asked again first. It throws `ExplorerRefusal` on any other refusal. A
 * question in a lane waits at least `LANE_SETTLE_MS`, and one that a newer
 * one in its lane replaced meanwhile is never sent and takes no turn
 * (`Superseded`): a board that steps through a line asks only where it is
 * when its turn comes. A question asked again before its answer is in shares
 * it, and gives way only while every ask was in its lane. Make one for every
 * caller that shares a token, so they share its pace.
 *
 * ```ts
 * const ask = pacedExplorer();
 * const { counts, total } = await ask(key, 1400, token);
 * await ask(key, 1400, token, 'board'); // gives way to the next 'board' question
 * ```
 */
export function pacedExplorer({
  // Looked up when it asks, so a fetch set after this module loads is the one used.
  fetch: get = (url, init) => fetch(url, init),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: Options = {}): AskLichess {
  // When the next request may go.
  let next = -Infinity;
  // The last request's answer, which the next one waits for.
  let answered: Promise<unknown> = Promise.resolve();
  // The newest question in each lane.
  const newest = new Map<string, Question>();
  // The questions not answered yet, each with the answer it shares, by what it asks.
  const open = new Map<string, { question: Question; answer: Promise<LichessAnswer> }>();
  const send = (question: Question, url: URL, token: string | undefined) => {
    // When it may go at the earliest.
    const earliest = question.lane === undefined ? -Infinity : Date.now() + LANE_SETTLE_MS;
    const response = answered.then(async () => {
      for (;;) {
        const slot = Math.max(Date.now(), next, earliest);
        await sleep(slot - Date.now());
        // Checked once its turn has come, after any wait (a 429's minute too).
        if (question.lane !== undefined && newest.get(question.lane) !== question) {
          // Closed at once, so that none asked from now on shares the drop.
          open.delete(question.id);
          throw new Superseded(question.asked);
        }
        next = slot + REQUEST_INTERVAL_MS;
        const sent = await get(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (sent.status !== 429) return sent;
        next = Date.now() + RETRY_AFTER_MS;
      }
    });
    answered = response.catch(() => {});
    return response;
  };
  const answer = async (question: Question, url: URL, token: string | undefined) => {
    const response = await send(question, url, token);
    if (!response.ok) throw new ExplorerRefusal(response.status, question.asked);
    const body = (await response.json()) as Games & { moves: (Games & { uci: string })[] };
    return {
      counts: Object.fromEntries(body.moves.map((move) => [move.uci, gameCount(move)])),
      total: gameCount(body),
    };
  };
  return (key, band, token, lane) => {
    const asked = `${band} ${key}`;
    const id = `${asked} ${token}`;
    const shared = open.get(id);
    const question = shared?.question ?? { id, asked, lane };
    // Asked outside its lane too, it no longer gives way.
    if (question.lane !== lane) question.lane = undefined;
    if (lane !== undefined) newest.set(lane, question);
    if (shared) return shared.answer;
    const answering = answer(question, explorerUrl(key, band), token).finally(() => {
      if (open.get(id)?.question === question) open.delete(id);
    });
    open.set(id, { question, answer: answering });
    return answering;
  };
}

/** A question to the explorer (`AskLichess`) that waits for its answer. */
interface Question {
  readonly id: string;
  /** What it asks, for its errors. */
  readonly asked: string;
  /** The lane whose newer question takes its place, if any. */
  lane: string | undefined;
}

const explorerUrl = (key: PositionKey, band: number) => {
  const url = new URL('https://explorer.lichess.ovh/lichess');
  url.search = new URLSearchParams({
    fen: `${key} 0 1`,
    ratings: String(band),
    speeds: SPEEDS.join(','),
    moves: String(MAX_MOVES),
    topGames: '0',
    recentGames: '0',
  }).toString();
  return url;
};

/** The explorer's results for a position or a move. */
interface Games {
  readonly white: number;
  readonly draws: number;
  readonly black: number;
}

const gameCount = ({ white, draws, black }: Games) => white + draws + black;

/**
 * `counts` with each move as lesson files write it (`recordedMove`). A move
 * `recordedMove` rejects keeps lichess's key, which no lesson move asks for.
 */
export function recordedCounts(key: PositionKey, counts: LichessCounts): MoveCounts {
  const pos = parsePositionKey(key)!;
  return Object.fromEntries(
    Object.entries(counts).map(([uci, games]) => [recordedMove(pos, uci) ?? uci, games]),
  );
}
