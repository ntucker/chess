import { type Color, COLORS } from '@/game/replay';
import { onDomain } from '@/lesson/lesson';

/** A value for each side of a game played elsewhere, as far as the game says. */
export type BySide<T> = Partial<Readonly<Record<Color, T>>>;

/** Who played each side. */
export type Players = BySide<string>;

/**
 * The side the player `name` played, in any case, or White, which a game is
 * seen from when neither player is `name`.
 */
export function sideOf(players: Players, name?: string): Color {
  if (!name) return 'white';
  const named = name.toLowerCase();
  return COLORS.find((color) => players[color]?.toLowerCase() === named) ?? 'white';
}

/** How a game played elsewhere ended, as PGN writes it: White won, Black won, or a draw. */
export type PgnResult = '1-0' | '0-1' | '1/2-1/2';

/** `text` as a PGN result, if it is one ("*", an unfinished game's, isn't). */
export const pgnResult = (text?: string): PgnResult | undefined =>
  text === '1-0' || text === '0-1' || text === '1/2-1/2' ? text : undefined;

/** The sites whose game pages the review links to. */
export type GameSite = 'lichess' | 'chess.com';

/** A game's page on lichess or chess.com (`gameLink`). */
export interface GameLinkTarget {
  readonly url: string;
  readonly site: GameSite;
}

/** Each site's domain, which its subdomains share. */
const SITES: readonly (readonly [domain: string, site: GameSite])[] = [
  ['lichess.org', 'lichess'],
  ['chess.com', 'chess.com'],
];

/** `url` as a link to a game's page on lichess or chess.com, over https; nothing for any other address. */
export function gameLink(url = ''): GameLinkTarget | undefined {
  const page = parsedUrl(url);
  if (page?.protocol !== 'https:' || page.pathname === '/') return undefined;
  const site = siteOf(page);
  return site && { url, site };
}

/**
 * The game, and the side, a lichess game page's address names
 * (`lichess.org/q7ZvsdUFabcd/black#12`), copied with or without its `https://`.
 *
 * ```ts
 * lichessGamePage('lichess.org/q7ZvsdUF/black'); // { id: 'q7ZvsdUF', side: 'black' }
 * ```
 */
export function lichessGamePage(text: string): { id: string; side?: Color } | undefined {
  if (/\s/.test(text)) return undefined;
  const page = parsedUrl(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  const path = page && siteOf(page) === 'lichess' ? page.pathname.match(LICHESS_GAME_PATH) : null;
  if (!path) return undefined;
  const [, id, side] = path;
  return side ? { id, side: side.toLowerCase() as Color } : { id };
}

/**
 * A lichess game page's path: the game's 8 characters, the 4 more a player's
 * own link adds, and a side. Only the first 8 name the game.
 */
const LICHESS_GAME_PATH = /^\/([a-z0-9]{8})(?:[a-z0-9]{4})?(?:\/(white|black))?\/?$/i;

/** The site `page` is on, if it is one the review links to. */
const siteOf = (page: URL) => SITES.find(([domain]) => onDomain(page, domain))?.[1];

/** `url` parsed, if it is one (`URL.canParse` may be missing from the phone's `URL`). */
function parsedUrl(url: string) {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}
