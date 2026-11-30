import { type ChesscomGameId, chesscomGamePage } from '@/game/origin';

/** How many months back a chess.com link's game is looked for. */
export const SEARCH_MONTHS = 12;

/**
 * The months a chess.com link's game is looked for in, newest first: the
 * last `SEARCH_MONTHS` of a player's archive (oldest first, as chess.com lists it).
 */
export const searchMonths = (archives: readonly string[]) =>
  archives.slice(-SEARCH_MONTHS).reverse();

/**
 * What a month's games, each as its PGN, newest first, say about the game
 * `link` names: the PGN that is its game, or that the search has passed a
 * live game, since every live game that month came before it (ids rise with
 * time and months are read newest first, so it would have been in a month
 * already read), or nothing, to look in the month before. A daily game can end
 * months after it starts, in a month of later ids, so the search for one reads
 * every month. Each game is known by its page alone, so no game is replayed.
 *
 * ```ts
 * findInMonth(pgns, { id: '186299800014', type: 'live' }); // its PGN, 'passed' or undefined
 * ```
 */
export function findInMonth(
  pgns: readonly string[],
  link: ChesscomGameId,
): string | 'passed' | undefined {
  const ids = pgns.flatMap((pgn) => {
    const page = chesscomGamePage(pgn.match(LINK_TAG)?.[1] ?? '');
    return page?.type === link.type ? [{ pgn, id: page.id }] : [];
  });
  const found = ids.find(({ id }) => id === link.id);
  if (found) return found.pgn;
  return link.type === 'live' && ids.length && ids.every(({ id }) => Number(id) < Number(link.id))
    ? 'passed'
    : undefined;
}

/** A chess.com game's page, in its PGN's `Link` tag. */
const LINK_TAG = /^\[Link "([^"]*)"\]/m;
