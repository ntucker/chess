/** What a person played in each position of their games, counted. */
import { cached } from '@/lesson/cache';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { positionHash } from '@/progress/progress';

import { movesOf, type ProfileGame } from './profile';

/** A move they played in a position, and in how many of their games. */
export interface PlayedMove {
  readonly uci: Uci;
  readonly games: number;
}

/**
 * Their own moves in the position `key`, in `games` (newest first, as a
 * profile keeps them): the most played first, and of two as often played, the
 * one played last. A game that comes back to the position counts once, with
 * the move it played first.
 *
 * ```ts
 * playedAt(profile.games, key); // [{ uci: 'c7c5', games: 8 }, { uci: 'e7e5', games: 1 }]
 * ```
 */
export const playedAt = (games: readonly ProfileGame[], key: PositionKey): readonly PlayedMove[] =>
  playedMoves(games).get(positionHash(key)) ?? NONE;

const NONE: readonly PlayedMove[] = [];

/** How many games `played` counts: those they have from the position. */
export const gamesIn = (played: readonly PlayedMove[]) =>
  played.reduce((sum, { games }) => sum + games, 0);

/** In how many of `played`'s games the move is `uci`. */
export const gamesOf = (played: readonly PlayedMove[], uci: Uci) =>
  played.find((move) => move.uci === uci)?.games ?? 0;

/** `playedAt` by each `positionHash` they moved in, counted once: a lesson asks at thousands of positions. */
export const playedMoves = (games: readonly ProfileGame[]) =>
  cached(indexes, games, '', () => countMoves(games));
const indexes = new WeakMap<readonly ProfileGame[], Map<string, PlayedIndex>>();
type PlayedIndex = ReadonlyMap<string, readonly PlayedMove[]>;

function countMoves(games: readonly ProfileGame[]): PlayedIndex {
  const counts = new Map<string, Map<Uci, number>>();
  for (const { side, moves, movedIn } of games) {
    const theirs = movesOf(side, moves);
    const met = new Set<string>();
    for (const [turn, position] of movedIn.entries()) {
      // A game that comes back to a position counts there once, with its first move.
      if (met.has(position)) continue;
      met.add(position);
      const uci = theirs[turn];
      const played = counts.get(position) ?? new Map<Uci, number>();
      played.set(uci, (played.get(uci) ?? 0) + 1);
      counts.set(position, played);
    }
  }
  // A stable sort: the games come newest first, so a tie stays with the move met first.
  return new Map(
    Array.from(counts, ([position, played]) => [
      position,
      Array.from(played, ([uci, count]) => ({ uci, games: count })).sort(
        (a, b) => b.games - a.games,
      ),
    ]),
  );
}
