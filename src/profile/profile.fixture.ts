import { type Color, playLine } from '@/game/replay';
import { uciLine } from '@/lesson/lesson.fixture';
import { positionHash } from '@/progress/progress';

import { newProfile, type ProfileGame } from './profile';

/** A game of theirs as `side`, from its moves in SAN. */
export function game(side: Color, ...sans: string[]): ProfileGame {
  const moves = uciLine(...sans);
  const movedIn = Array.from(playLine(moves), ({ pos, key }) => (pos.turn === side ? key : ''))
    .slice(0, moves.length)
    .flatMap((key) => (key ? [positionHash(key)] : []));
  return { at: 0, site: 'lichess', speed: 'blitz', side, moves, later: [], movedIn };
}

/** Ned, a player of lichess, as the source of a set-up's shares. */
export const NED = { from: 'person', site: 'lichess', name: 'Ned', rating: 1500 } as const;

/** Ned, with `games`. */
export const profileOf = (...games: ProfileGame[]) => ({
  ...newProfile({ site: 'lichess', name: 'Ned' }),
  games,
});
