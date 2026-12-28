import type { Color } from '@/game/replay';
import { pastTheirGames } from '@/profile/opponent';
import type { ProfileGames } from '@/profile/profile';

/** What the opponent's strength is for with a person chosen: they play their own moves first. */
export const BEYOND_THEIR_GAMES = 'Where they have no game';

/**
 * Whose moves `profile`, playing `side`, makes after `line`, in the words the
 * bar puts before how the engine plays: their own, or no longer.
 */
export const theirMoves = (profile: ProfileGames, side: Color, line: readonly string[]) =>
  pastTheirGames(profile, side, line) ? 'Past their games,' : 'Their moves, then';
