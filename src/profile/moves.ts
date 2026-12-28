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
export function playedAt(games: readonly ProfileGame[], key: PositionKey): PlayedMove[] {
  const position = positionHash(key);
  const played = new Map<Uci, number>();
  for (const { side, moves, movedIn } of games) {
    const first = movedIn.indexOf(position);
    if (first < 0) continue;
    const uci = movesOf(side, moves)[first];
    played.set(uci, (played.get(uci) ?? 0) + 1);
  }
  // A stable sort: the games come newest first, so a tie stays with the move met first.
  return Array.from(played, ([uci, count]) => ({ uci, games: count })).sort(
    (a, b) => b.games - a.games,
  );
}
