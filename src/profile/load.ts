/**
 * Loading a person's games a page at a time: what to ask their site next, and
 * what its answer adds. Each page is saved as it arrives, so loading stops and
 * carries on anywhere, and a site is asked for each stretch of games once.
 */
import { Chess } from 'chessops/chess';
import { type Game, parsePgn, type PgnNodeData } from 'chessops/pgn';

import { chesscomArchives, chesscomMonthPgns } from '@/chesscom/games';
import { sidePlayed } from '@/game/origin';
import { type Color, opposite, playUnchecked, positionKey } from '@/game/replay';
import { importedGame, paceOf, splitPgn, startedAt } from '@/import/game';
import { lichessPlayerPgn } from '@/lichess/games';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { positionHash } from '@/progress/progress';
import { SiteFailure } from '@/sites/answer';

import {
  type LoadedSpan,
  MOST_GAMES,
  PROFILE_PLIES,
  PROFILE_SPEEDS,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
} from './profile';

/**
 * What to ask a site next, by an end of the stretch loaded: the games `before`
 * it (the newest of all, while nothing is loaded), or those `after` it.
 */
export type Ask = { readonly before: number | undefined } | { readonly after: number };

/**
 * The next page `profile` is missing, if any: first the games played since it
 * was last checked, when that was before `opened` (the moment the app opened,
 * so each visit looks once), then older ones until it has as many as wanted.
 */
export function nextAsk(profile: ProfileGames, opened: number): Ask | undefined {
  const { loaded, checked } = profile;
  const checks = checked < opened;
  if (!loaded) return checks ? { before: undefined } : undefined;
  if (checks) return { after: loaded.to };
  return hasWanted(profile) ? undefined : { before: loaded.from };
}

/** Whether as many of `profile`'s games as wanted are loaded, or all they have played. */
export const hasWanted = ({ complete, games, wanted }: ProfileGames) =>
  complete || games.length >= wanted;

/** Names what an ask asks, so two asks for one page are known as one. */
export const askKey = (ask: Ask) =>
  'after' in ask ? `after ${ask.after}` : `before ${ask.before ?? 'now'}`;

/** What a site answered to an `Ask`. */
export interface Page {
  readonly games: readonly ProfileGame[];
  /** The stretch it covered, games that don't count included; undefined when it held none. */
  readonly covers: LoadedSpan | undefined;
  /** Whether there is nothing further that way. */
  readonly last: boolean;
}

/** `profile` with the `page` its site answered to `ask` at `now` (milliseconds since 1970). */
export function withPage(profile: ProfileGames, ask: Ask, page: Page, now: number): ProfileGames {
  const { loaded } = profile;
  const newest = 'after' in ask ? page.last : ask.before === undefined;
  return newestKept({
    ...profile,
    games: joined(profile.games, page.games),
    loaded:
      loaded && page.covers
        ? {
            from: Math.min(loaded.from, page.covers.from),
            to: Math.max(loaded.to, page.covers.to),
          }
        : (page.covers ?? loaded),
    complete: 'after' in ask ? profile.complete : page.last,
    checked: newest ? now : profile.checked,
  });
}

/** `profile` without the games older than its newest `MOST_GAMES`, as if they had not been asked for. */
function newestKept(profile: ProfileGames): ProfileGames {
  const { games, loaded } = profile;
  if (!loaded || games.length <= MOST_GAMES) return profile;
  const kept = games.slice(0, MOST_GAMES);
  return { ...profile, games: kept, loaded: { ...loaded, from: kept.at(-1)!.at }, complete: false };
}

/** Both lists' games, newest first, each once: a page's edge repeats the game it carries on from. */
function joined(kept: readonly ProfileGame[], added: readonly ProfileGame[]): ProfileGame[] {
  const known = new Set(kept.map(gameKey));
  return [...kept, ...added.filter((game) => !known.has(gameKey(game)))].sort(
    (a, b) => b.at - a.at,
  );
}

const gameKey = ({ at, from }: ProfileGame) => `${at} ${from}`;

/** Asks `id`'s site for a page of their games. */
export const askGames = (id: ProfileId, ask: Ask): Promise<Page> =>
  id.site === 'lichess' ? askLichess(id.name, ask) : askChesscom(id.name, ask);

/** How many games a page of lichess's holds: it sends about 25 a second, so one takes four. */
const LICHESS_PAGE = 100;

async function askLichess(name: string, ask: Ask): Promise<Page> {
  const pgn = await lichessPlayerPgn(name, {
    max: LICHESS_PAGE,
    speeds: PROFILE_SPEEDS,
    ...('after' in ask ? { since: ask.after } : { until: ask.before }),
  });
  const read = await readGames(splitPgn(pgn), name);
  const times = read.map(({ at }) => at);
  return {
    games: read.flatMap(({ game }) => game ?? []),
    covers: times.length ? { from: Math.min(...times), to: Math.max(...times) } : undefined,
    last: read.length < LICHESS_PAGE,
  };
}

/**
 * chess.com serves games by the month, so a page is one month, and the stretch
 * loaded runs from the start of the oldest month read to the start of the
 * month to read next: the latest, which may still get games.
 */
async function askChesscom(name: string, ask: Ask): Promise<Page> {
  const months = await monthsFor(name, ask);
  const starts = months.map(monthStart);
  const index =
    'after' in ask
      ? starts.findIndex((start) => start >= ask.after)
      : starts.findLastIndex((start) => start < (ask.before ?? Infinity));
  if (index < 0) return { games: [], covers: undefined, last: true };
  const pgns = await chesscomMonthPgns(months[index]).catch((error: unknown) => {
    // A month chess.com no longer has is passed over, or it would hold back all
    // beyond it. Any other failure may be over soon, so the page fails, to be
    // asked for again.
    if (!(error instanceof SiteFailure && error.status === 404)) throw error;
    return [];
  });
  const read = await readGames(pgns, name);
  return {
    games: read.flatMap(({ game }) => game ?? []),
    covers: { from: starts[index], to: starts[index + 1] ?? starts[index] },
    last: 'after' in ask ? index === months.length - 1 : index === 0,
  };
}

/** Each player's months as last asked for while the app is open, by their name in lower case. */
const monthsKnown = new Map<string, readonly string[]>();

/** `name`'s months, asked for again only where `ask` looks for new games: older months don't change. */
async function monthsFor(name: string, ask: Ask) {
  const key = name.toLowerCase();
  const older = 'before' in ask && ask.before !== undefined;
  const known = older ? monthsKnown.get(key) : undefined;
  if (known) return known;
  const months = await chesscomArchives(name);
  monthsKnown.set(key, months);
  return months;
}

/** When a month of chess.com's archive (`…/games/2024/03`) starts, in seconds since 1970. */
function monthStart(month: string) {
  const [year, number] = month.split('/').slice(-2).map(Number);
  return Date.UTC(year, number - 1) / 1000;
}

/**
 * The games of `pgns`, one each, by when each started, with what practising against
 * `name` needs of it, unless it doesn't count: another pace, a variant, no
 * move of theirs, or neither player theirs. It reads a slice at a time
 * between frames, since replaying a page's games takes a phone a while.
 */
async function readGames(
  pgns: readonly string[],
  name: string,
): Promise<{ at: number; game?: ProfileGame }[]> {
  const read: { at: number; game?: ProfileGame }[] = [];
  let until = performance.now() + SLICE_MS;
  for (const pgn of pgns) {
    const [parsed] = parsePgn(pgn);
    const at = parsed && startedAt(parsed);
    if (at !== undefined) read.push({ at, game: readGame(parsed, at, name) });
    if (performance.now() < until) continue;
    await new Promise((resolve) => setTimeout(resolve));
    until = performance.now() + SLICE_MS;
  }
  return read;
}

/** How long a slice of reading takes: half of a frame. */
const SLICE_MS = 8;

function readGame(parsed: Game<PgnNodeData>, at: number, name: string): ProfileGame | undefined {
  const speed = paceOf(parsed);
  // Before its moves are replayed, which most of the time goes to.
  if (!speed || !PROFILE_SPEEDS.includes(speed)) return undefined;
  const imported = importedGame(parsed, PROFILE_PLIES);
  const side = imported?.standard ? sidePlayed(imported.players, name) : undefined;
  if (!imported || !side) return undefined;
  const { moves, ratings, result, opening, from } = imported;
  const movedIn = positionsOf(moves, side).map(positionHash);
  if (!movedIn.length) return undefined;
  const rating = ratings[side];
  const against = ratings[opposite(side)];
  return { at, side, moves, movedIn, rating, against, result, opening, from };
}

/** The positions of `moves`, legal from the start, in which `side` made one of them. */
function positionsOf(moves: readonly Uci[], side: Color): PositionKey[] {
  const pos = Chess.default();
  return moves.flatMap((uci) => {
    const key = pos.turn === side ? [positionKey(pos)] : [];
    playUnchecked(pos, uci);
    return key;
  });
}
