/**
 * A move's share of the games at its position: one definition for every
 * caller (docs/plans/opportunities.md, Shape). Pure, and on game counts, so
 * a caller holding raw lichess explorer counts uses it as a lesson does.
 */
import type { LessonMove, LessonPosition, SetupMove, SetupNode } from './lesson';

/** A position fewer of a band's games reach is too thin to judge by them: the finder asks Maia there (`repliesAt`). */
export const MIN_GAMES = 100;

/** Whether `games` (a position's, or a bound on them) are too few to judge by (`MIN_GAMES`). */
export const thinBy = (games: number | undefined) => games !== undefined && games < MIN_GAMES;

/** Whether too few of some band's games reach `entry` (`thinBy`), so its moves carry Maia's estimate. */
export const thinInSomeBand = ({ games }: LessonPosition | SetupNode) =>
  games?.some(thinBy) ?? false;

/** `move` without counts of its own: neither its games nor the Maia estimate that stands in for them. */
export const uncounted = <M extends LessonMove>({
  games: _games,
  estimate: _estimate,
  ...move
}: M) => move;

/** A rating band: an index into `Lesson.popularity.ratingBands`, or every band summed. */
export type Band = number | 'all';

/** The games a move was played in, in `band`, if the guide counts them. */
export const moveGames = ({ games }: LessonMove | SetupMove, band: Band) => countIn(games, band);

/** The games that reached a position, in `band`, if measured. */
export const positionGames = ({ games }: LessonPosition | SetupNode, band: Band) =>
  countIn(games, band);

/** Orders moves the most played over every band first, those without counts last. */
export const mostPlayedFirst = (a: LessonMove | SetupMove, b: LessonMove | SetupMove) =>
  (moveGames(b, 'all') ?? -1) - (moveGames(a, 'all') ?? -1);

const countIn = (games: readonly number[] | undefined, band: Band) =>
  band === 'all' ? games?.reduce((sum, n) => sum + n, 0) : games?.[band];

/**
 * A move's share, from 0 to 1: its games over the position's own total where
 * that is measured, else over the sum of the listed moves' games (older
 * data). Undefined for a move without counts, or where nothing was counted.
 */
export function moveShare(
  games: number | undefined,
  listed: number,
  total?: number,
): number | undefined {
  const of = total ?? listed;
  return games === undefined || of <= 0 ? undefined : games / of;
}

/**
 * Each of `entry`'s moves' share in `band` (`moveShare`), by move: undefined
 * for a move without counts there, and for every move without a band.
 * `entry` is a lesson position or a node of a set-up's lines (`SetupNode`);
 * where fewer than `MIN_GAMES` of the band's games reach it, its moves'
 * shares are Maia's (`LessonMove.estimate`, `SetupMove.estimate`).
 */
export function bandShare<M extends LessonMove | SetupMove>(
  entry: (LessonPosition | SetupNode) & { readonly moves: readonly M[] },
  band: number | undefined,
) {
  if (band === undefined) return () => undefined;
  const listed = entry.moves.reduce((sum, move) => sum + (moveGames(move, band) ?? 0), 0);
  const total = positionGames(entry, band);
  const estimated = thinBy(total);
  return (move: M) =>
    (estimated ? move.estimate?.[band] : undefined) ??
    moveShare(moveGames(move, band), listed, total);
}

/**
 * Whether `band` measured `entry`: some games reach it, or one of its moves
 * has a share there. A total of 0 counts as unmeasured: the importer writes
 * 0 both where the band found no games and where it never asked.
 */
export function measuredIn(entry: LessonPosition | SetupNode, band: number) {
  if ((positionGames(entry, band) ?? 0) > 0) return true;
  const share = bandShare(entry, band);
  return entry.moves.some((move) => share(move) !== undefined);
}
