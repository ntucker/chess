import type { Color } from '@/game/replay';
import { describeOpponent, type Opponent } from '@/opponent/opponent';
import { pastTheirGames } from '@/profile/opponent';
import type { ProfileGames } from '@/profile/profile';

/** What the opponent's strength is for with a person chosen: they play their own moves first. */
export const BEYOND_THEIR_GAMES = 'Where they have no game';

/**
 * Whose moves `profile`, playing `side`, makes after `line`, in the words the
 * bar puts before how the engine plays: their own, no longer, or not yet.
 */
function theirMoves(profile: ProfileGames, side: Color, line: readonly string[]) {
  if (!profile.games.length && !profile.complete) return 'Until their games load,';
  return pastTheirGames(profile, side, line) ? 'Past their games,' : 'Their moves, then';
}

/**
 * How `profile` plays `side` after `line`, as `describeOpponent` words
 * it: their own moves, then `opponent`'s where they have no game.
 */
export function describePerson(
  profile: ProfileGames,
  side: Color,
  line: readonly string[],
  opponent: Opponent,
) {
  const whose = theirMoves(profile, side, line);
  const { lead, style } = describeOpponent(opponent);
  return { name: profile.name, lead: `${whose} ${lead.toLowerCase()}`, style: `${whose} ${style}` };
}
