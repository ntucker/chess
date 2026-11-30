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
  lichessPgn(`/game/export/${id}`, 'No lichess game with that link.');

/** The lichess player `name`'s newest `max` games as PGN, newest first. */
export const lichessPlayerPgn = (name: string, max: number) =>
  lichessPgn(`/api/games/user/${encodeURIComponent(name)}`, 'No lichess player by that name.', {
    max: String(max),
  });

/**
 * lichess's PGN at `path`, with the opening's name and none of the clocks or
 * evaluations the review doesn't read; `missing` says why when lichess answers 404.
 */
async function lichessPgn(path: string, missing: string, params: Record<string, string> = {}) {
  const query = new URLSearchParams({
    ...params,
    opening: 'true',
    clocks: 'false',
    evals: 'false',
  });
  const response = await fetch(`${LICHESS}${path}?${query}`, {
    headers: { Accept: 'application/x-chess-pgn' },
  }).catch(() => {
    throw new Error('lichess could not be reached.');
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
