import { Endpoint } from '@data-client/rest';

import { gameFromPgn, gamesFromPgn, type ImportedGame } from '@/import/game';
import { lichessGamePgn, lichessPlayerPgn } from '@/lichess/games';

/** How many of a player's games a list shows: lichess's newest. */
const RECENT_GAMES = 20;

/**
 * The lichess game `id` (its 8 characters). Games don't change once played,
 * so an answer is kept.
 *
 * ```ts
 * const game = useSuspense(getLichessGame, 'q7ZvsdUF');
 * ```
 */
export const getLichessGame = new Endpoint(
  async (id: string): Promise<ImportedGame> => {
    const game = gameFromPgn(await lichessGamePgn(id));
    if (!game) throw new Error('That lichess game has no moves.');
    return game;
  },
  { name: 'getLichessGame', dataExpiryLength: Infinity },
);

/**
 * The lichess player `name`'s newest games (`RECENT_GAMES`), newest first.
 * lichess matches a name in any case, so one player shares one answer however
 * it is typed. It is kept for a few minutes, while new games are rare.
 *
 * ```ts
 * const games = useSuspense(getLichessGames, 'erik');
 * ```
 */
export const getLichessGames = new Endpoint(
  async (name: string): Promise<ImportedGame[]> =>
    gamesFromPgn(await lichessPlayerPgn(name, RECENT_GAMES)),
  {
    name: 'getLichessGames',
    key: (name: string) => `getLichessGames ${name.toLowerCase()}`,
    dataExpiryLength: 5 * 60 * 1000,
  },
);
