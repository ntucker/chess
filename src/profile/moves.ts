/** What a person played in each position of their games, counted. */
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
  indexOf(games).get(positionHash(key)) ?? NONE;

const NONE: readonly PlayedMove[] = [];

/** `games`' own moves by the `positionHash` they were played in, counted once: a lesson asks at thousands of positions. */
function indexOf(games: readonly ProfileGame[]): ReadonlyMap<string, readonly PlayedMove[]> {
  let index = indexes.get(games);
  if (!index) indexes.set(games, (index = countMoves(games)));
  return index;
}
const indexes = new WeakMap<readonly ProfileGame[], ReadonlyMap<string, readonly PlayedMove[]>>();

function countMoves(games: readonly ProfileGame[]) {
  const counts = new Map<string, Map<Uci, number>>();
  for (const { side, moves, movedIn } of games) {
    const theirs = movesOf(side, moves);
    // A game that comes back to a position counts there once.
    for (const position of new Set(movedIn)) {
      const uci = theirs[movedIn.indexOf(position)];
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
