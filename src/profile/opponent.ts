/** Plays as a person does: their own moves, while their games have them. */
import type { GameOpponent } from '@/game/game';
import { type Color, keyTurn, playUnchecked, positionKey, readPositionKey } from '@/game/replay';
import type { PositionKey } from '@/lesson/lesson';
import { freshReply } from '@/lesson/opponent';
import { lineKeys } from '@/lesson/select';

import { playedAt, type PlayedMove } from './moves';
import { type ProfileGames, type ProfileId, profileKey } from './profile';

/** A move they played, with the position it leads to. */
interface PlayedReply extends PlayedMove {
  readonly next: PositionKey;
}

/**
 * Picks a person's reply from `replies`, the moves they played, most played
 * first, after `line`, whose positions are `keys`.
 */
type PickPlayed = (
  replies: readonly PlayedReply[],
  keys: readonly PositionKey[],
  line: readonly string[],
) => PlayedReply | undefined;

/**
 * `profile` as the opponent of a game: the move they played most in the
 * position (or `pick`'s), even one they played once, and `beyond`'s where
 * they have no game. Like the guide, it passes over a move that comes back to
 * a position the game has been in while there is another (`freshReply`).
 *
 * ```ts
 * profileOpponent(profile, gameOpponent(ctrl, opponent));
 * ```
 */
export const profileOpponent = (
  profile: ProfileGames,
  beyond: GameOpponent,
  pick?: PickPlayed,
): GameOpponent => ({
  // Another once their first games load, or as Practice starts or ends, so a
  // reply still on its way is asked for again; more games don't ask again.
  id: [profileKey(profile), !profile.games.length && 'no games', pick && 'picked', beyond.id]
    .filter(Boolean)
    .join(':'),
  name: profile.name,
  reply: async (line) => {
    const keys = lineKeys(line);
    const key = keys.at(-1)!;
    const replies = playedAt(profile.games, key).map((played) => ({
      ...played,
      next: positionKey(playUnchecked(readPositionKey(key)!, played.uci)),
    }));
    return (pick ?? freshReply)(replies, keys, line)?.uci ?? beyond.reply(line);
  },
});

/**
 * Whether `profile`, playing `side`, has no game from the position they last
 * replied in, or reply in next, after `line`: the engine plays there. Not
 * while none of their games have loaded.
 */
export function pastTheirGames(
  { games, complete }: ProfileGames,
  side: Color,
  line: readonly string[],
) {
  if (!games.length && !complete) return false;
  const key = lineKeys(line).findLast((at) => keyTurn(at) === side);
  return key !== undefined && !playedAt(games, key).length;
}

/**
 * A pick for practice, so the learner meets everything the person plays: the
 * most played of the moves met least so far. Example: they answer 1.e4 with
 * 1...c5 in 8 games and 1...e5 in 2. The first run meets 1...c5, the second
 * 1...e5, the third 1...c5 again. It remembers while the caller keeps it, each
 * person's moves apart; the same `line` array asked again (a retry) gives the
 * same move.
 */
export function leastMet(): (person: ProfileId) => PickPlayed {
  const picks = new Map<string, PickPlayed>();
  return (person) => {
    const key = profileKey(person);
    const pick = picks.get(key) ?? leastMetOf();
    picks.set(key, pick);
    return pick;
  };
}

/** `leastMet`'s pick for one person. */
function leastMetOf(): PickPlayed {
  // By the position a move is played from: another order of moves can lead to the same one.
  const met = new Map<string, number>();
  const answered = new WeakMap<readonly string[], PlayedReply>();
  return (replies, keys, line) => {
    const answer = answered.get(line);
    if (answer) return answer;
    const moveKey = ({ uci }: PlayedReply) => `${keys.at(-1)} ${uci}`;
    const timesMet = (reply: PlayedReply) => met.get(moveKey(reply)) ?? 0;
    // A stable sort, so of two met as often the most played comes first.
    const pick = freshReply(
      [...replies].sort((a, b) => timesMet(a) - timesMet(b)),
      keys,
    );
    if (pick) {
      met.set(moveKey(pick), timesMet(pick) + 1);
      answered.set(line, pick);
    }
    return pick;
  };
}
