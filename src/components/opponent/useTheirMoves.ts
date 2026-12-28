import { useMemo } from 'react';

import type { Color } from '@/game/replay';
import { pastTheirGames } from '@/profile/opponent';
import type { ProfileGames } from '@/profile/profile';

/**
 * Whose moves the opponent plays after `line`, in the words the bar puts
 * before how the engine plays: a person's own, or no longer, where they have
 * no game. Nothing with nobody chosen.
 */
export const useTheirMoves = (
  profile: ProfileGames | undefined,
  side: Color,
  line: readonly string[],
) =>
  useMemo(() => {
    if (!profile) return undefined;
    return pastTheirGames(profile, side, line) ? 'Past their games,' : 'Their moves, then';
  }, [profile, side, line]);
