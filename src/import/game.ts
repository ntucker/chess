import { Chess } from 'chessops/chess';
import { parsePgn } from 'chessops/pgn';

import { type Color, playMove, sanToUci } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

/** Who played each side, by colour, as far as the game says. */
export type Players = Partial<Readonly<Record<Color, string>>>;

/** How a game ended, as PGN writes it: White won, Black won, or a draw. */
export type GameResult = '1-0' | '0-1' | '1/2-1/2';

/** A game's pace, as both sites sort games by it. */
export type Speed = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';

/** A game read from elsewhere (a pasted PGN, a lichess or chess.com game), ready to review. */
export interface ImportedGame {
  /** The main line's moves from the start (UCI, castling as the app records it), up to the first illegal one. */
  readonly moves: readonly Uci[];
  readonly players: Players;
  readonly result?: GameResult;
  /** The opening's name, as the site that wrote the game named it. */
  readonly opening?: string;
  readonly speed?: Speed;
  /** The day it was played, `2017-12-02`. */
  readonly date?: string;
  /** The game's own page on lichess or chess.com (`gameLink`). */
  readonly from?: string;
  /** Standard chess from the start position, which is all the review knows. */
  readonly standard: boolean;
}

/** The first game in `pgn`, or none when it holds no moves. */
export function gameFromPgn(pgn: string): ImportedGame | undefined {
  const [game] = parsePgn(pgn);
  if (!game) return undefined;
  const tag = (name: string) => {
    const value = game.headers.get(name)?.trim();
    return value && value !== '?' && value !== '-' ? value : undefined;
  };
  const variant = tag('Variant');
  const standard = !tag('FEN') && (!variant || /^(standard|chess)$/i.test(variant));
  const moves = standard ? mainLine(game.moves.mainline()) : [];
  if (standard && !moves.length) return undefined;
  const result = tag('Result');
  return {
    moves,
    players: { white: tag('White'), black: tag('Black') },
    result: result === '1-0' || result === '0-1' || result === '1/2-1/2' ? result : undefined,
    opening: tag('Opening') ?? openingFromUrl(tag('ECOUrl')),
    speed: speedOf(tag('TimeControl')),
    date: dateOf(tag('UTCDate') ?? tag('Date')),
    from: gameLink(tag('Link') ?? tag('Site'))?.url,
    standard,
  };
}

/** The main line's moves as UCI, up to the first that isn't legal. */
function mainLine(nodes: Iterable<{ readonly san: string }>): Uci[] {
  const pos = Chess.default();
  const moves: Uci[] = [];
  for (const { san } of nodes) {
    const uci = sanToUci(pos, san);
    if (!uci) break;
    playMove(pos, uci);
    moves.push(uci);
  }
  return moves;
}

/** Chess.com's opening, from the last part of its page's address: `…/Caro-Kann-Defense-Advance-Variation-3...c5`. */
function openingFromUrl(url?: string) {
  const slug = url?.split('/').pop();
  // Its moves follow the name, from the first that starts with a number.
  return slug?.split(/-\d/)[0].replace(/-/g, ' ') || undefined;
}

/**
 * The pace of a `TimeControl` tag: seconds plus seconds a move (`180+2`), as
 * lichess counts it (the clock plus 40 moves' increments), or a day a move (`1/86400`).
 */
export function speedOf(control?: string): Speed | undefined {
  if (!control) return undefined;
  if (control.includes('/')) return 'daily';
  const [base, increment = 0] = control.split('+').map(Number);
  if (!Number.isFinite(base) || !Number.isFinite(increment)) return undefined;
  const total = base + 40 * increment;
  return total < 180 ? 'bullet' : total < 480 ? 'blitz' : total < 1500 ? 'rapid' : 'classical';
}

/** A PGN date (`2017.12.02`) as `2017-12-02`, when it names a whole day. */
function dateOf(date?: string) {
  const day = date?.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  return day ? `${day[1]}-${day[2]}-${day[3]}` : undefined;
}

/** The sites whose game pages the review links to. */
export type GameSite = 'lichess' | 'chess.com';

/** A game page's address on either site, over https; React Native's URL can't read a host. */
const GAME_PAGE = /^https:\/\/(lichess\.org|(?:www\.)?chess\.com)\/\S+$/;

/** `url` as a link to a game's page on lichess or chess.com; nothing for any other address. */
export function gameLink(
  url?: string,
): { readonly url: string; readonly site: GameSite } | undefined {
  const host = url?.match(GAME_PAGE)?.[1];
  return url && host ? { url, site: host === 'lichess.org' ? 'lichess' : 'chess.com' } : undefined;
}

/** The learner's score in a game that ended: 1 for a win, ½ for a draw, 0 for a loss. */
export function scoreOf(result: GameResult | undefined, side: Color) {
  if (!result) return undefined;
  if (result === '1/2-1/2') return '½';
  return (result === '1-0') === (side === 'white') ? '1' : '0';
}

/** When a game was played, as a list says it: "Today", "Yesterday", "Nov 22", or "Dec 2017" in another year. */
export function dayLabel(date: string, today: Date) {
  const [year, month, day] = date.split('-').map(Number);
  const played = new Date(year, month - 1, day);
  const days = Math.round((startOfDay(today) - played.getTime()) / DAY_MS);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return played.toLocaleDateString('en-US', {
    month: 'short',
    ...(year === today.getFullYear() ? { day: 'numeric' } : { year: 'numeric' }),
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;
const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
