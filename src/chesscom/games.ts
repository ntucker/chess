/**
 * Games on chess.com, as PGN, from its public API: a player's archive of
 * months, and each month's games. chess.com serves them to anyone, with no
 * token, but has no call for one game by its id. A failure says why in one line.
 */

import { answeredWithout, type Failures, siteAnswer, SiteFailure } from '@/sites/answer';

/** chess.com's public API. */
const API = 'https://api.chess.com/pub';

/**
 * The months the chess.com player `name` has games in, oldest first, each as
 * the address of its games (which `chesscomMonthPgns` reads).
 *
 * ```ts
 * const months = await chesscomArchives('erik');
 * ```
 */
export async function chesscomArchives(name: string): Promise<string[]> {
  const url = `${API}/player/${encodeURIComponent(name.toLowerCase())}/games/archives`;
  const response = await siteAnswer('chess.com', url, PLAYER_FAILURES);
  const { archives } = (await response.json()) as { archives?: unknown };
  // Only chess.com's own addresses are asked for later.
  return Array.isArray(archives)
    ? archives.filter((month): month is string => String(month).startsWith(`${API}/`))
    : [];
}

const PLAYER_FAILURES: Failures = { missing: 'No chess.com player by that name.' };

/**
 * A month's games (an address from `chesscomArchives`), each as its PGN,
 * oldest first. chess.com fails the games of a heavy month (thousands of
 * games) with an error while its PGN of them works, so such a failure reads
 * that instead (newest first, so it is turned round); a request it asks to
 * wait, or that gets no answer, fails as it is.
 */
export async function chesscomMonthPgns(month: string): Promise<string[]> {
  try {
    const response = await siteAnswer('chess.com', month, MONTH_FAILURES);
    const { games } = (await response.json()) as { games?: readonly { pgn?: unknown }[] };
    return (games ?? []).flatMap(({ pgn }) => (typeof pgn === 'string' ? [pgn] : []));
  } catch (error) {
    // Anything else, such as JSON that doesn't parse, may still read as PGN.
    if (error instanceof SiteFailure && !answeredWithout(error)) throw error;
    const response = await siteAnswer('chess.com', `${month}/pgn`, MONTH_FAILURES);
    return (await response.text()).split(/\n\s*\n(?=\[Event )/).reverse();
  }
}

const MONTH_FAILURES: Failures = { missing: 'chess.com has lost that month of games.' };
