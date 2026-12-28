import { Chess } from 'chessops/chess';
import { type Game, parsePgn, type PgnNodeData } from 'chessops/pgn';

import { type BySide, gameLink, type PgnResult, pgnResult, type Players } from '@/game/origin';
import { parsePosition, playMove, positionKey, sanToUci } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

/** A game's pace, as both sites sort games by it. */
export type Speed = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';

/** A game read from elsewhere (a pasted PGN, a lichess or chess.com game), ready to review. */
export interface ImportedGame {
  /** The main line's moves from the start (UCI, castling as the app records it), up to the first illegal one. */
  readonly moves: readonly Uci[];
  readonly players: Players;
  /** Each side's rating when the game was played, as the site that wrote it rated them. */
  readonly ratings: BySide<number>;
  readonly result?: PgnResult;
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

/**
 * The first game in `pgn` (`gamesFromPgn`), or none when it holds none. Games
 * after it aren't replayed, so a long export pasted whole reads quickly.
 */
export function gameFromPgn(pgn: string): ImportedGame | undefined {
  for (const game of parsePgn(pgn)) {
    const imported = importedGame(game);
    if (imported) return imported;
  }
  return undefined;
}

/**
 * Every game in `pgn`, as a site's export of a player's games writes them,
 * leaving out standard games with no moves. A variant or a game from a set-up
 * position comes back with no moves, marked not `standard`.
 */
export const gamesFromPgn = (pgn: string): ImportedGame[] =>
  parsePgn(pgn).flatMap((game) => importedGame(game) ?? []);

/** Each game of a site's export as its own PGN, for reading many a few at a time. */
export const splitPgn = (pgn: string): string[] => pgn.split(/\n\s*\n(?=\[Event )/);

/**
 * One game a PGN holds, unless it is standard chess with no moves. `plies`
 * stops its moves after that many, for a reader of many games' openings.
 */
export function importedGame(
  game: Game<PgnNodeData>,
  plies: number = Infinity,
): ImportedGame | undefined {
  const tag = (name: string) => tagOf(game, name);
  const variant = tag('Variant');
  const fen = tag('FEN');
  const standard = (!fen || isStartFen(fen)) && (!variant || /^(standard|chess)$/i.test(variant));
  const moves = standard ? mainLine(game.moves.mainline(), plies) : [];
  if (standard && !moves.length) return undefined;
  return {
    moves,
    players: { white: tag('White'), black: tag('Black') },
    ratings: { white: ratingOf(tag('WhiteElo')), black: ratingOf(tag('BlackElo')) },
    result: pgnResult(tag('Result')),
    opening: tag('Opening') ?? openingFromUrl(tag('ECOUrl')),
    speed: paceOf(game),
    date: dateOf(tag('UTCDate') ?? tag('Date')),
    from: (gameLink(tag('Link')) ?? gameLink(tag('Site')))?.url,
    standard,
  };
}

/** A game's tag, when it says something. */
function tagOf(game: Game<PgnNodeData>, name: string) {
  const value = game.headers.get(name)?.trim();
  return value && value !== '?' && value !== '-' ? value : undefined;
}

/** When a game started, in seconds since 1970, as both sites write it (`UTCDate`, `UTCTime`). */
export function startedAt(game: Game<PgnNodeData>): number | undefined {
  const day = dateOf(tagOf(game, 'UTCDate'));
  const at = day && Date.parse(`${day}T${tagOf(game, 'UTCTime') ?? '00:00:00'}Z`) / 1000;
  return at || undefined;
}

/** The pace a game's tags give it (`speedOf`), which needs none of its moves. */
export const paceOf = (game: Game<PgnNodeData>) => speedOf(tagOf(game, 'TimeControl'));

/** The start position's key (`positionKey`), which some boards write as a FEN tag on an ordinary game. */
const START_KEY = positionKey(Chess.default());

/** Whether `fen` is the start position, however its move counters read. */
function isStartFen(fen: string) {
  const pos = parsePosition(fen);
  return !!pos && positionKey(pos) === START_KEY;
}

/** The main line's first `plies` moves as UCI, up to the first that isn't legal. */
function mainLine(nodes: Iterable<{ readonly san: string }>, plies: number): Uci[] {
  const pos = Chess.default();
  const moves: Uci[] = [];
  for (const { san } of nodes) {
    if (moves.length >= plies) break;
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

/** A day's length. */
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_SECONDS = DAY_MS / 1000;

/**
 * The pace of a `TimeControl` tag, as lichess counts it (the clock plus 40
 * moves' increments): seconds plus seconds a move (`180+2`). A period of moves
 * in seconds (`40/9000`, the first of `40/9000:3600`) counts its seconds; a day
 * or more a move (`1/86400`) is a correspondence game.
 */
export function speedOf(control?: string): Speed | undefined {
  // Moves from 1, and at most 7 digits of seconds (lichess's longest, 14 days a move, has 7) and 4 of increment.
  const period = control?.split(':')[0].match(/^(?:([1-9]\d*)\/)?(\d{1,7})(?:\+(\d{1,4}))?$/);
  if (!period) return undefined;
  const [, moves, base, increment = '0'] = period;
  if (moves && Number(base) / Number(moves) >= DAY_SECONDS) return 'daily';
  const total = Number(base) + 40 * Number(increment);
  return total < 180 ? 'bullet' : total < 480 ? 'blitz' : total < 1500 ? 'rapid' : 'classical';
}

/** A rating tag (`1850`) as a number, when it is one. */
function ratingOf(tag?: string) {
  return tag && /^[1-9]\d{0,3}$/.test(tag) ? Number(tag) : undefined;
}

/** A PGN date (`2017.12.02`) as `2017-12-02`, when it names a whole day. */
function dateOf(date?: string) {
  const day = date?.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  return day ? `${day[1]}-${day[2]}-${day[3]}` : undefined;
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

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
