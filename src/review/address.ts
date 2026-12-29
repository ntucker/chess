import { type Color, COLORS, replay } from '@/game/replay';
import { gameLink, type GameOrigin, parseRating, pgnResult } from '@/game/origin';
import { LESSON_MODES, type LessonMode } from '@/lesson/guidance';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { lessonHref, startsWith } from '@/lesson/openings';
import type { LessonId } from '@/resources/lesson';

/** The params named `Name`, as an address has them: unchecked, and any may be missing. */
export type AddressParams<Name extends string> = { readonly [N in Name]?: string };

/** The params that name a game played elsewhere (`originParams` writes them, `readOrigin` reads them). */
const ORIGIN_PARAMS = [
  // Who played White and Black.
  'white',
  'black',
  // Their ratings then, on the game's site.
  'whiteElo',
  'blackElo',
  // The game's page on lichess or chess.com.
  'from',
  // How the game ended (`PgnResult`), when its board doesn't show it.
  'result',
] as const;
type OriginParams = AddressParams<(typeof ORIGIN_PARAMS)[number]>;

/**
 * The params of the review's address (`reviewHref` writes it):
 * `/review?moves=e2e4 c7c6&side=black&lesson=caro-kann`.
 */
export const REVIEW_PARAMS = [
  // The game's moves (UCI) from the start, separated by spaces (`addressMoves`).
  'moves',
  // The learner's side.
  'side',
  // The lesson the game was played in, if any.
  'lesson',
  // The move the review opens at (`addressPly`); at the start without one.
  'ply',
  // The lesson's mode the game was played in (`LessonMode`): only Practice's
  // review hides each mistake's answer for a retry.
  'mode',
  ...ORIGIN_PARAMS,
] as const;
export type ReviewAddress = AddressParams<(typeof REVIEW_PARAMS)[number]>;

/**
 * The params of an openings address (`OPENINGS_PARAMS`) that say where the
 * game starts and whose game it is, which a set clears unless it names them.
 */
export const START_PARAMS = [
  // The variation of the lesson to open.
  'variation',
  // The moves (UCI, separated by spaces) the game starts having played: "Play on from here".
  'moves',
  // The move of `moves` the game is shown at, their last without one: a shared position. Naming
  // the last says the game was played elsewhere, so nobody replies to it (`addressPlayed`).
  'ply',
  // The side the game is played from, at the start (a lesson's address has its own).
  'side',
  ...ORIGIN_PARAMS,
] as const;

/** The params of the openings page's address: `/`, or a lesson's (`/lesson/<id>`). */
export const OPENINGS_PARAMS = [
  // The lesson's id.
  'id',
  ...START_PARAMS,
  // The opportunity the learner opened from the list (`opportunityName`), with `moves` the game it shows: Back returns to the game
  // before it. Not a start param, since it names the entry, not the game:
  // closing it leaves the game as it is.
  'opportunity',
] as const;
export type OpeningsParams = AddressParams<(typeof OPENINGS_PARAMS)[number]>;

/** The params of the free-game page's address (`playOnHref` writes it): `/play?moves=e2e4 e7e5&side=black`. */
export const PLAY_PARAMS = [
  // The moves (UCI, separated by spaces) the game starts having played.
  'moves',
  // The learner's side.
  'side',
] as const;

/** `names` as params to set that drop them from the address. */
export const clearedParams = (names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, undefined]));

/**
 * The review of a game: its moves from the start, the learner's side, and
 * its lesson, if any; opened at `ply` past the start, as a shared link does.
 * A lesson's game names its `mode`. A game played elsewhere names
 * where it came from (`GameOrigin`).
 */
export const reviewHref = (
  moves: readonly Uci[],
  side: Color,
  lesson?: LessonId,
  { ply, mode, ...origin }: { readonly ply?: number; readonly mode?: LessonMode } & GameOrigin = {},
) =>
  ({
    pathname: '/review',
    params: {
      moves: moves.join(' '),
      side,
      ...(lesson && { lesson }),
      ...(ply ? { ply: String(ply) } : {}),
      ...(mode && { mode }),
      ...originParams(origin),
    },
  }) as const;

/** The lesson's mode an address names (`?mode=practice`), if it names one. */
export const addressMode = ({ mode }: Pick<ReviewAddress, 'mode'>) =>
  LESSON_MODES.find((named) => named === mode);

/** The params a game played elsewhere adds to an address (`readOrigin` reads them back). */
const originParams = ({ players, ratings, from, result }: GameOrigin = {}): OriginParams => ({
  ...(players?.white && { white: players.white }),
  ...(players?.black && { black: players.black }),
  ...(ratings?.white && { whiteElo: String(ratings.white) }),
  ...(ratings?.black && { blackElo: String(ratings.black) }),
  ...(from && { from }),
  ...(result && { result }),
});

/**
 * The game played elsewhere an address names, if it names one: its page
 * only on lichess or chess.com, its result only as a PGN writes one.
 */
export function readOrigin({
  white,
  black,
  whiteElo,
  blackElo,
  from,
  result,
}: OriginParams): GameOrigin | undefined {
  const players = { white: white || undefined, black: black || undefined };
  const ratings = { white: parseRating(whiteElo), black: parseRating(blackElo) };
  const origin = { players, ratings, from: gameLink(from)?.url, result: pgnResult(result) };
  return players.white || players.black || origin.from || origin.result ? origin : undefined;
}

/**
 * A game played elsewhere, which the board holds as it is, with no reply to
 * it: an imported game's moves, and where it came from, or a line the
 * review's Explore opened, which names no origin.
 */
export type PlayedGame = GameOrigin & { readonly moves: readonly Uci[] };

/**
 * The game played elsewhere that an address starts, if it names a legal move
 * and either an origin (an imported game) or its last move as the one shown
 * (`positionHref`).
 */
export function addressPlayed(
  address: OriginParams & { readonly moves?: string; readonly ply?: string },
): PlayedGame | undefined {
  const origin = readOrigin(address);
  const moves = addressMoves(address.moves);
  const held = origin !== undefined || addressPly(address.ply) === moves.length;
  return moves.length && held ? { ...origin, moves } : undefined;
}

/**
 * A link to the openings page at the position after the first `ply` of
 * `moves`, from `side`: in `lesson`'s page, which plays from its own side,
 * or at the start, which names the side (`/?moves=e2e4 g7g6&side=black`).
 * It keeps the whole game, so the moves after the position are there to
 * step through, and at an earlier move no opponent replies. A game played
 * elsewhere names where it came from (`origin`, empty when nothing says),
 * and has no reply at its last move either (`addressPlayed`).
 */
export function positionHref(
  moves: readonly Uci[],
  ply: number,
  side: Color,
  lesson?: LessonId,
  origin?: GameOrigin,
) {
  const at = {
    moves: moves.join(' '),
    // None at the last move, which an address shows unless told; naming it says the game was played elsewhere.
    ...((ply < moves.length || origin) && { ply: String(ply) }),
    ...originParams(origin),
  };
  return lesson
    ? ({ pathname: lessonHref(lesson), params: at } as const)
    : ({ pathname: '/', params: { ...at, side } } as const);
}

/** The side an address names (`?side=`), which counts only with moves. */
export const addressSide = ({ moves, side }: Pick<ReviewAddress, 'moves' | 'side'>) =>
  moves === undefined ? undefined : COLORS.find((color) => color === side);

/** The ply an address names (`?ply=2`), if it names a whole number; the moves it shows at clamp it. */
export function addressPly(ply?: string): number | undefined {
  const named = Number(ply);
  return ply && Number.isInteger(named) ? named : undefined;
}

/**
 * The moves an address names, as `reviewHref` or `playOnHref` wrote them, up
 * to the first that isn't legal: `?moves=e2e4 e2e5 e7e5` reads as 1.e4.
 */
export function addressMoves(moves = ''): Uci[] {
  if (!moves) return [];
  const line = moves.split(' ');
  return line.slice(0, replay(line).length - 1);
}

/**
 * "Play on from here": the game's page, starting a game that has played
 * `moves`. A lesson's page plays from its own side (`?moves=`); the
 * free-game page takes the learner's side too (`/play?moves=…&side=black`).
 */
export const playOnHref = (moves: readonly Uci[], side: Color, lesson?: LessonId) =>
  lesson
    ? positionHref(moves, moves.length, side, lesson)
    : ({ pathname: '/play', params: { moves: moves.join(' '), side } } as const);

/**
 * The review's Explore: the openings page at the position after `shown`, the
 * moves to the review's board (`positionHref`). On the reviewed game's own
 * moves it keeps the whole of `game` and its `origin`; the learner's own
 * line goes alone, as it isn't the game its players played. Either was played
 * elsewhere, so no opponent replies until the learner plays on.
 */
export const exploreHref = (
  game: readonly Uci[],
  shown: readonly Uci[],
  side: Color,
  lesson?: LessonId,
  origin?: GameOrigin,
) =>
  startsWith(game, shown)
    ? positionHref(game, shown.length, side, lesson, origin ?? {})
    : positionHref(shown, shown.length, side, lesson, {});

/**
 * An opportunity as its address names it: its set-up's position, and which
 * guide of it opened, since the lesson, the learner's saves and the finder
 * can each have one there. So Back, Forward and a reload open the same one,
 * wherever the game has gone.
 */
export type OpportunityName =
  /** The lesson's own. */
  | { readonly key: PositionKey; readonly from?: undefined }
  /** One the learner saved, or the finder found, in the lesson with the id `lesson` (`openingsLesson`'s before one is picked). */
  | { readonly key: PositionKey; readonly from: 'saved' | 'found'; readonly lesson: string };

/** An opportunity's name as text (`readOpportunity`): `saved:slav:<position key>`, or a lesson's own, its key alone. */
export const opportunityName = (at: OpportunityName) =>
  at.from ? `${at.from}:${at.lesson}:${at.key}` : at.key;

/** The opportunity `name` names (`opportunityName`). */
export function readOpportunity(name: string): OpportunityName {
  const [from, lesson, ...key] = name.split(':');
  return from === 'saved' || from === 'found'
    ? { key: key.join(':'), from, lesson }
    : { key: name };
}

/**
 * An opportunity opened from the list (`opportunity`, its `opportunityName`):
 * the page of the position `at` names (`positionHref`'s arguments), in
 * a lesson or at the start, as a history entry of its own, so Back returns
 * to the game before it.
 */
export function opportunityHref(opportunity: string, ...at: Parameters<typeof positionHref>) {
  const { pathname, params } = positionHref(...at);
  return { pathname, params: { ...params, opportunity } } as const;
}
