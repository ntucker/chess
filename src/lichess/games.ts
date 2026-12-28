/**
 * Games on lichess, as PGN: one game by its id, or a player's newest. lichess
 * serves them to anyone, with no token. A failure says why in one line.
 */

import type { Speed } from '@/import/game';
import { type Failures, siteAnswer } from '@/sites/answer';
import { inTurn } from '@/sites/turn';

import { LICHESS } from './oauth';

/**
 * The lichess game `id` (its 8 characters) as PGN.
 *
 * ```ts
 * const pgn = await lichessGamePgn('q7ZvsdUF');
 * ```
 */
export const lichessGamePgn = (id: string) => lichessPgn(`/game/export/${id}`, GAME_FAILURES);

const GAME_FAILURES: Failures = {
  missing: 'No lichess game with that link.',
  // lichess answers a game it doesn't have with a 404 that a browser can't read
  // (no CORS header, unlike the player list's), so the request fails as if
  // lichess were out of reach.
  unreachable: 'No lichess game with that link, or lichess could not be reached.',
};

/** Which of a player's games to ask for, and in what order. */
interface GameSpan {
  readonly max: number;
  /** Only games at these paces; any, left out. */
  readonly speeds?: readonly Speed[];
  /** Games started at or after this second, oldest first. */
  readonly since?: number;
  /** Games started at or before this second, newest first; left out with `since`, the newest. */
  readonly until?: number;
}

/**
 * The lichess player `name`'s games in `span` as PGN. One request at a time:
 * lichess refuses a second while it sends the first.
 *
 * ```ts
 * const newest = await lichessPlayerPgn('erik', { max: 10 });
 * const older = await lichessPlayerPgn('erik', { max: 100, until: 1700000000 });
 * ```
 */
export const lichessPlayerPgn = (name: string, { max, speeds, since, until }: GameSpan) =>
  inTurn('lichess-player-games', () =>
    lichessPgn(`/api/games/user/${encodeURIComponent(name)}`, PLAYER_FAILURES, {
      max: String(max),
      ...(speeds && { perfType: speeds.join() }),
      ...(since !== undefined && { since: String(since * 1000), sort: 'dateAsc' }),
      // lichess counts in milliseconds, so to the end of that second.
      ...(until !== undefined && { until: String(until * 1000 + 999) }),
    }),
  );

const PLAYER_FAILURES: Failures = { missing: 'No lichess player by that name.' };

/**
 * lichess's PGN at `path`, with the opening's name and none of the clocks or
 * evaluations the review doesn't read.
 */
async function lichessPgn(path: string, failures: Failures, params: Record<string, string> = {}) {
  const query = new URLSearchParams({
    ...params,
    opening: 'true',
    clocks: 'false',
    evals: 'false',
  });
  return siteAnswer('lichess', `${LICHESS}${path}?${query}`, failures, {
    Accept: 'application/x-chess-pgn',
  });
}
