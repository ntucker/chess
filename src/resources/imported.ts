import { Endpoint } from '@data-client/rest';

import { fetchOk, HttpError } from '@/files/fetchOk';
import { gameFromPgn, gamesFromPgn, type ImportedGame } from '@/import/game';
import { LICHESS } from '@/lichess/oauth';

/** How many of a player's games a list shows: lichess's newest. */
export const RECENT_GAMES = 20;

/**
 * The lichess game `id` (its 8 characters), read from lichess's PGN. Games
 * don't change once played, so an answer is kept.
 *
 * ```ts
 * const game = useSuspense(getLichessGame, 'q7ZvsdUF');
 * ```
 */
export const getLichessGame = new Endpoint(
  async (id: string): Promise<ImportedGame> => {
    const game = gameFromPgn(
      await lichessPgn(`/game/export/${id}`, 'No lichess game with that link.'),
    );
    if (!game) throw new Error('That lichess game has no moves.');
    return game;
  },
  { name: 'getLichessGame', dataExpiryLength: Infinity },
);

/**
 * The lichess player `name`'s newest games (`RECENT_GAMES`), newest first.
 * Ask with the name in lower case, as lichess matches it, so one player
 * shares one answer; it is kept for a few minutes, while new games are rare.
 *
 * ```ts
 * const games = useSuspense(getLichessGames, 'erik');
 * ```
 */
export const getLichessGames = new Endpoint(
  async (name: string): Promise<ImportedGame[]> =>
    gamesFromPgn(
      await lichessPgn(
        `/api/games/user/${encodeURIComponent(name)}`,
        'No lichess player by that name.',
        { max: String(RECENT_GAMES) },
      ),
    ),
  { name: 'getLichessGames', dataExpiryLength: 5 * 60 * 1000 },
);

/**
 * lichess's PGN at `path`, with the opening's name and none of the clocks or
 * evaluations the review doesn't read. A failure says why in one line, with
 * `missing` for a 404.
 */
async function lichessPgn(path: string, missing: string, params: Record<string, string> = {}) {
  const query = new URLSearchParams({
    ...params,
    opening: 'true',
    clocks: 'false',
    evals: 'false',
  });
  let response: Response;
  try {
    response = await fetchOk(`${LICHESS}${path}?${query}`, {
      headers: { Accept: 'application/x-chess-pgn' },
    });
  } catch (error) {
    if (!(error instanceof HttpError)) throw new Error('lichess could not be reached.');
    throw new Error(
      error.status === 404
        ? missing
        : error.status === 429
          ? 'lichess asked to wait a minute. Try again then.'
          : `lichess answered ${error.status}.`,
    );
  }
  return response.text();
}
