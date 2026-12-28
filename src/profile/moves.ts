/** What a person played in each position of their games, counted. */
import type { PositionKey, Uci } from '@/lesson/lesson';
import { positionHash } from '@/progress/progress';

import type { ProfileGame } from './profile';

/** A move they played in a position, and in how many of their games. */
export interface PlayedMove {
  readonly uci: Uci;
  readonly games: number;
}

const NONE: readonly PlayedMove[] = [];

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
export const playedAt = (
  games: readonly ProfileGame[],
  key: PositionKey,
): readonly PlayedMove[] => {
  let positions = counted.get(games);
  if (!positions) counted.set(games, (positions = countMoves(games)));
  return positions.get(positionHash(key)) ?? NONE;
};

/** Each list of games counted, by the `positionHash` of the position. */
const counted = new WeakMap<readonly ProfileGame[], ReadonlyMap<string, readonly PlayedMove[]>>();

function countMoves(games: readonly ProfileGame[]) {
  const positions = new Map<string, Map<Uci, number>>();
  for (const { side, moves, movedIn } of games) {
    const first = side === 'white' ? 0 : 1;
    movedIn.forEach((position, n) => {
      if (movedIn.indexOf(position) !== n) return;
      const played = positions.get(position) ?? new Map<Uci, number>();
      positions.set(position, played);
      const uci = moves[first + 2 * n];
      played.set(uci, (played.get(uci) ?? 0) + 1);
    });
  }
  return new Map(
    Array.from(positions, ([position, played]) => [
      position,
      // A stable sort: the games come newest first, so a tie stays with the move met first.
      Array.from(played, ([uci, count]) => ({ uci, games: count })).sort(
        (a, b) => b.games - a.games,
      ),
    ]),
  );
}
