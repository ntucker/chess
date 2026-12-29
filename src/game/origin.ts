import { type Color, COLORS } from '@/game/replay';
import { onDomain } from '@/lesson/lesson';

/** A value for each side of a game played elsewhere, as far as the game says. */
export type BySide<T> = Partial<Readonly<Record<Color, T>>>;

/** Who played each side. */
export type Players = BySide<string>;

/** The side `name` played, in any case, if they played either. */
export const sidePlayed = (players: Players, name: string): Color | undefined =>
  COLORS.find((color) => players[color]?.toLowerCase() === name.toLowerCase());

/**
 * The side the first of `names` to have played it played, in any case, or
 * White, which a game is seen from when none of them is a player.
 *
 * ```ts
 * sideOf({ white: 'zarasdrta', black: 'Erik' }, undefined, 'erik'); // 'black'
 * ```
 */
export function sideOf(players: Players, ...names: (string | undefined)[]): Color {
  for (const name of names) {
    const side = name && sidePlayed(players, name);
    if (side) return side;
  }
  return 'white';
}

/** A rating as PGN writes one (`1850`) as a number, when it is one. */
export const parseRating = (text?: string) =>
  text && /^[1-9]\d{0,3}$/.test(text) ? Number(text) : undefined;

/** How a game played elsewhere ended, as PGN writes it: White won, Black won, or a draw. */
export type PgnResult = '1-0' | '0-1' | '1/2-1/2';

/** `text` as a PGN result, if it is one ("*", an unfinished game's, isn't). */
export const pgnResult = (text?: string): PgnResult | undefined =>
  text === '1-0' || text === '0-1' || text === '1/2-1/2' ? text : undefined;

/** The sites whose game pages the review links to. */
export const GAME_SITES = ['lichess', 'chess.com'] as const;
export type GameSite = (typeof GAME_SITES)[number];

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

/** Where a game played elsewhere came from: who played it, and its page there. */
export interface GameOrigin {
  readonly players?: Players;
  /** Each side's rating then, on the site it was played on. */
  readonly ratings?: BySide<number>;
  /** Its page's address (`gameLink`). */
  readonly from?: string;
  /** How it ended there: a resignation, a timeout or an agreed draw leaves no sign on the board. */
  readonly result?: PgnResult;
}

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
  const path = pageOn(text, 'lichess')?.pathname.match(LICHESS_GAME_PATH);
  if (!path) return undefined;
  const [, id, side] = path;
  return side ? { id, side: side.toLowerCase() as Color } : { id };
}

/**
 * A lichess game page's path: the game's 8 characters, the 4 more a player's
 * own link adds, and a side. Only the first 8 name the game.
 */
const LICHESS_GAME_PATH = /^\/([a-z0-9]{8})(?:[a-z0-9]{4})?(?:\/(white|black))?\/?$/i;

/** How a chess.com game was played: live, or a move a day. Each has its own run of ids. */
export type ChesscomGameType = 'live' | 'daily';

/** A chess.com game, as its page's address names it. */
export interface ChesscomGameId {
  readonly id: string;
  readonly type: ChesscomGameType;
}

/**
 * The game a chess.com game page's address names, from the game, the old
 * game or the analysis page (`chess.com/game/live/186299800014`).
 *
 * ```ts
 * chesscomGamePage('chess.com/analysis/game/daily/1067252730'); // { id: '1067252730', type: 'daily' }
 * ```
 */
export function chesscomGamePage(text: string): ChesscomGameId | undefined {
  const path = pageOn(text, 'chess.com')?.pathname.match(CHESSCOM_GAME_PATH);
  if (!path) return undefined;
  const [, type, oldType, id] = path;
  return { id, type: (type ?? oldType).toLowerCase() as ChesscomGameType };
}

/** A chess.com game page's path: `/game/live/{id}`, `/live/game/{id}`, either under `/analysis`. */
const CHESSCOM_GAME_PATH =
  /^(?:\/analysis)?\/(?:game\/(live|daily)|(live|daily)\/game)\/(\d+)\/?$/i;

/** Whether a chess.com page is of a game against its computer players: `/game/computer/{id}`, or that under `/analysis`. */
export const chesscomComputerPage = (text: string) =>
  /^(?:\/analysis)?\/game\/computer\//i.test(pageOn(text, 'chess.com')?.pathname ?? '');

/** `text` as an address on `site`, copied with or without its `https://`. */
function pageOn(text: string, site: GameSite) {
  if (/\s/.test(text)) return undefined;
  const page = parsedUrl(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  return page && siteOf(page) === site ? page : undefined;
}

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
