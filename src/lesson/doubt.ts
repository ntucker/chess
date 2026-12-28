/**
 * Whether what an opportunity says of the person played against rests on a
 * single one of their games: one is enough to count, but they may play
 * otherwise next time.
 */
import type { SetupOpportunity } from './opportunities';
import type { GuideOutline } from './opportunityGuide';
import { type CountedShare, personCount } from './share';

export type Doubt =
  /** A number of it rests on a move they played in one game. */
  | 'restsOnce'
  /** It shows a move they played in one game, which no number rests on alone. */
  | 'playedOnce'
  /** Their only game from there went past it. */
  | 'passedOnce';

/** What an opportunity's meters rest on. */
export type Grounds = Pick<SetupOpportunity, 'reachOnce' | 'left' | 'trapped'>;

/** What of an opportunity's meters rests on one game: its `guide` tells whether its lines trap by one, and its likeliest `mistake` whether they passed it by. */
export function metersDoubt(
  grounds: Grounds,
  guide?: Pick<GuideOutline, 'once'>,
  mistake?: CountedShare,
): Doubt | undefined {
  if (grounds.reachOnce || (grounds.trapped && guide?.once)) return 'restsOnce';
  const count = mistake && personCount(mistake);
  const passed = grounds.left?.games === 1 || (count?.of === 1 && !count.games);
  return passed ? 'passedOnce' : undefined;
}
