import { Endpoint } from '@data-client/rest';

import { chesscomArchives, chesscomMonthPgns } from '@/chesscom/games';
import type { ChesscomGameId } from '@/game/origin';
import { findInMonth, SEARCH_MONTHS, searchMonths } from '@/import/archive';
import { answeredWithout } from '@/sites/answer';
import { gameFromPgn, gamesFromPgn, type ImportedGame } from '@/import/game';
import { lichessGamePgn, lichessPlayerPgn } from '@/lichess/games';

/** How many of a player's games a list shows at least, where the site has them. */
const RECENT_GAMES = 20;

/**
 * How many of a chess.com month's games a list shows at most, newest first: a
 * heavy month holds thousands, and each game read replays its moves.
 */
const MONTH_GAMES = 50;

/** How long a player's list is kept, while new games are rare. */
const LIST_EXPIRY = 5 * 60 * 1000;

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
    gamesFromPgn(await lichessPlayerPgn(name, { max: RECENT_GAMES })),
  {
    name: 'getLichessGames',
    key: (name: string) => `getLichessGames ${name.toLowerCase()}`,
    dataExpiryLength: LIST_EXPIRY,
  },
);

/**
 * The chess.com player `name`'s games of their latest month, and of the month
 * before when that holds fewer than `RECENT_GAMES`, newest first, at most
 * `MONTH_GAMES` of each. chess.com matches a name in any case, as lichess does.
 *
 * ```ts
 * const games = useSuspense(getChesscomGames, 'erik');
 * ```
 */
export const getChesscomGames = new Endpoint(
  async (name: string): Promise<ImportedGame[]> => {
    const [latest, previous] = (await chesscomArchives(name)).slice(-2).reverse();
    if (!latest) return [];
    const games = await chesscomMonth(latest);
    return games.length < RECENT_GAMES && previous
      ? [...games, ...(await chesscomMonth(previous))]
      : games;
  },
  {
    name: 'getChesscomGames',
    key: (name: string) => `getChesscomGames ${name.toLowerCase()}`,
    dataExpiryLength: LIST_EXPIRY,
  },
);

/** Each site's list of a player's games. */
export const PLAYER_GAMES = { lichess: getLichessGames, 'chess.com': getChesscomGames } as const;

/** A chess.com game's link (`game`), and a player of it, whose archive holds it. */
export interface ChesscomLookup {
  readonly game: ChesscomGameId;
  readonly player: string;
}

/**
 * The chess.com game a link names, found among its `player`'s games of the
 * last `SEARCH_MONTHS` months, since chess.com has no call for one game by its
 * id. A month chess.com can't send is passed over, and the failure then
 * says so. Games don't change once played, so an answer is kept.
 *
 * ```ts
 * const game = useSuspense(getChesscomGame, { game: { id: '186299800014', type: 'live' }, player: 'erik' });
 * ```
 */
export const getChesscomGame = new Endpoint(
  async ({ game, player }: ChesscomLookup): Promise<ImportedGame> => {
    let lost = false;
    for (const month of searchMonths(await chesscomArchives(player))) {
      const pgns = await chesscomMonthPgns(month).catch((error: unknown) => {
        if (!answeredWithout(error)) throw error;
        lost = true;
        return [];
      });
      const found = findInMonth(pgns.reverse(), game);
      if (found === 'passed') break;
      if (found) {
        const imported = gameFromPgn(found);
        if (!imported) throw new Error('That chess.com game has no moves.');
        return imported;
      }
    }
    const searched = lost ? 'months chess.com could send' : `last ${SEARCH_MONTHS} months`;
    throw new Error(`${player} has no chess.com game with that link in the ${searched}.`);
  },
  {
    name: 'getChesscomGame',
    key: ({ game, player }: ChesscomLookup) =>
      `getChesscomGame ${game.type}/${game.id} ${player.toLowerCase()}`,
    dataExpiryLength: Infinity,
  },
);

/** A chess.com month's newest `MONTH_GAMES` games (an address from its archive), newest first. */
async function chesscomMonth(month: string) {
  const pgns = (await chesscomMonthPgns(month)).slice(-MONTH_GAMES).reverse();
  return pgns.flatMap((pgn) => gameFromPgn(pgn) ?? []);
}
