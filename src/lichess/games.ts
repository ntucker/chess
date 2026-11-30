/**
 * Games on lichess, as PGN: one game by its id, or a player's newest. lichess
 * serves them to anyone, with no token. A failure says why in one line.
 */

import { LICHESS } from './oauth';

/**
 * The lichess game `id` (its 8 characters) as PGN.
 *
 * ```ts
 * const pgn = await lichessGamePgn('q7ZvsdUF');
 * ```
 */
export const lichessGamePgn = (id: string) =>
  lichessPgn(`/game/export/${id}`, NO_GAME, NO_GAME_OR_UNREACHABLE);

const NO_GAME = 'No lichess game with that link.';
/**
 * lichess answers a game it doesn't have with a 404 that a browser can't read
 * (no CORS header), so the request fails as if lichess were out of reach.
 */
const NO_GAME_OR_UNREACHABLE = 'No lichess game with that link, or lichess could not be reached.';

/** The lichess player `name`'s newest `max` games as PGN, newest first. */
export const lichessPlayerPgn = (name: string, max: number) =>
  lichessPgn(
    `/api/games/user/${encodeURIComponent(name)}`,
    'No lichess player by that name.',
    UNREACHABLE,
    { max: String(max) },
  );

const UNREACHABLE = 'lichess could not be reached.';

/**
 * lichess's PGN at `path`, with the opening's name and none of the clocks or
 * evaluations the review doesn't read; `missing` says why when lichess answers
 * 404, and `unreachable` when the request gets no answer it can read.
 */
async function lichessPgn(
  path: string,
  missing: string,
  unreachable: string,
  params: Record<string, string> = {},
) {
  const query = new URLSearchParams({
    ...params,
    opening: 'true',
    clocks: 'false',
    evals: 'false',
  });
  const response = await fetch(`${LICHESS}${path}?${query}`, {
    headers: { Accept: 'application/x-chess-pgn' },
  }).catch(() => {
    throw new Error(unreachable);
  });
  if (!response.ok) throw new Error(refusal(response.status, missing));
  return response.text();
}

/** Why lichess answered `status`. */
function refusal(status: number, missing: string) {
  if (status === 404) return missing;
  if (status === 429) return 'lichess asked to wait a minute. Try again then.';
  return `lichess answered ${status}.`;
}
