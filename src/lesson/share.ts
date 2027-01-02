/**
 * A move's share of the games at its position: one definition for every
 * caller (docs/plans/opportunities.md, Shape). Pure, and on game counts, so
 * a caller holding raw lichess explorer counts uses it as a lesson does.
 */
import { plural } from '@/words';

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

/** A move's share, and how many games it is of where they are one person's: too few for a percentage. */
export interface CountedShare {
  readonly share?: number;
  readonly ofGames?: number;
}

/** A move's share in a band, and whether it is Maia's estimate, not a count of games. */
export interface BandShare extends CountedShare {
  readonly estimated?: true;
}

/** In how many of a person's games from a position they played a move. */
export interface GameCount {
  readonly games: number;
  readonly of: number;
}

/** A person's `count` games, in words, `noun` (`gameNoun`) saying of which format: "their 9 rapid games", "their one game". Without it they may have more, so "their 9 counted games". */
export const theirGamesText = (count: number, noun = 'counted game') =>
  `their ${count === 1 ? `one ${noun}` : plural(count, noun)}`;

/** A count of a person's games, in words (`theirGamesText`): "8 of their 9 games", "their one game", "none of their one game". */
export const gameCountText = ({ games, of }: GameCount, noun?: string) =>
  games === 1 && of === 1
    ? theirGamesText(of, noun)
    : `${games ? games.toLocaleString('en-US') : 'none'} of ${theirGamesText(of, noun)}`;

/** The count behind a share of one person's games; none for any other share. */
export const personCount = ({ share, ofGames }: CountedShare): GameCount | undefined =>
  share === undefined || ofGames === undefined
    ? undefined
    : { games: Math.round(share * ofGames), of: ofGames };

/** Whether a person played a move in one game only, which they may not repeat. */
export const playedOnce = (share: CountedShare) => personCount(share)?.games === 1;

/** The games `band` counts of `entry`'s moves together. */
export const listedGames = (
  { moves }: { readonly moves: readonly (LessonMove | SetupMove)[] },
  band: number,
) => moves.reduce((sum, move) => sum + (moveGames(move, band) ?? 0), 0);

/** The most played first, those without a share last; Array.sort is stable, so equal ones keep their order. */
export const byShare = (a: { readonly share?: number }, b: { readonly share?: number }) =>
  (b.share ?? -1) - (a.share ?? -1);

/**
 * Each of `entry`'s moves' share in `band` (`moveShare`), by move: none
 * for a move without counts there, and for every move without a band.
 * `entry` is a lesson position or a node of a set-up's lines (`SetupNode`);
 * where fewer than `MIN_GAMES` of the band's games reach it, its moves'
 * shares are Maia's (`LessonMove.estimate`, `SetupMove.estimate`), unless
 * they are one person's (`personLesson`), who has few games and yet plays as they do.
 */
export function bandShares<M extends LessonMove | SetupMove>(
  entry: (LessonPosition | SetupNode) & { readonly moves: readonly M[] },
  band: number | undefined,
): (move: M) => BandShare {
  if (band === undefined) return () => ({});
  const listed = listedGames(entry, band);
  const total = positionGames(entry, band);
  const thin = !entry.byPerson && thinBy(total);
  const counted = entry.byPerson && { ofGames: total };
  return (move) => {
    const estimate = thin ? move.estimate?.[band] : undefined;
    return estimate === undefined
      ? { share: moveShare(moveGames(move, band), listed, total), ...counted }
      : { share: estimate, estimated: true };
  };
}

/** `bandShares`' numbers alone, for a caller that never says whose they are. */
export function bandShare<M extends LessonMove | SetupMove>(
  ...at: Parameters<typeof bandShares<M>>
) {
  const shares = bandShares(...at);
  return (move: M) => shares(move).share;
}

/**
 * Whether `band` measured `entry`: some games reach it, or one of its moves
 * has a share there. A total of 0 alone doesn't count: the importer writes 0
 * both where the band found no games and where it never asked.
 */
export function measuredIn(entry: LessonPosition | SetupNode, band: number) {
  if ((positionGames(entry, band) ?? 0) > 0) return true;
  const share = bandShare(entry, band);
  return entry.moves.some((move) => share(move) !== undefined);
}
