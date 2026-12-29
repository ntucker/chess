import { isObject } from '@/context/storage';
import { PROFILE_SPEEDS } from '@/profile/profile';
import { siteAnswer } from '@/sites/answer';

import { LICHESS } from './oauth';

/** A player someone follows on lichess, which is what lichess has for friends. */
export interface FollowedPlayer {
  readonly name: string;
  /** Their rating at the pace they play most, of those that count (`PROFILE_SPEEDS`); none before a game at one. */
  readonly rating: number | undefined;
}

/**
 * The players the owner of `token` follows, by name. lichess answers only a
 * token whose sign-in asked for `follow:read` (`LICHESS_SCOPES`).
 *
 * ```ts
 * const players = await lichessFollowing(token);
 * ```
 */
export async function lichessFollowing(token: string): Promise<FollowedPlayer[]> {
  const answer = await siteAnswer(
    'lichess',
    `${LICHESS}/api/rel/following`,
    { missing: 'lichess has no list of who you follow.' },
    { Accept: 'application/x-ndjson', Authorization: `Bearer ${token}` },
  );
  // A line for each player, and a blank one now and then to keep the connection open.
  const players = answer.split('\n').flatMap((line) => (line.trim() ? readPlayer(line) : []));
  return players.sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));
}

/** The player of one line of lichess's answer; none for a closed account, which has no games to play from. */
function readPlayer(line: string): FollowedPlayer[] {
  const player: unknown = JSON.parse(line);
  if (!isObject(player) || typeof player.username !== 'string' || player.disabled) return [];
  const perfs = isObject(player.perfs) ? player.perfs : {};
  const played = PROFILE_SPEEDS.flatMap((speed) => {
    const perf = perfs[speed];
    return isObject(perf) && Number(perf.games) > 0
      ? [{ games: Number(perf.games), rating: Number(perf.rating) }]
      : [];
  });
  const [most] = played.sort((a, b) => b.games - a.games);
  return [{ name: player.username, rating: most?.rating }];
}
