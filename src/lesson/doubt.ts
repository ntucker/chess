/**
 * Whether what an opportunity says of the person played against rests on a
 * single one of their games: one is enough to count, but they may play
 * otherwise next time.
 */
import type { SetupOpportunity } from './opportunities';
import type { GuideOutline } from './opportunityGuide';
import { type CountedShare, personCount } from './share';

export type Doubt =
  /** It rests on a move they played in one game. */
  | 'playedOnce'
  /** Their only game from there went past it. */
  | 'passedOnce';

/** What of an opportunity's meters rests on one game: its set-up's `guide` tells whose lines trap, and its likeliest `mistake` where they pass it by. */
export function metersDoubt(
  setup: Pick<SetupOpportunity, 'reachOnce' | 'left' | 'trapped'>,
  guide?: Pick<GuideOutline, 'once'>,
  mistake?: CountedShare,
): Doubt | undefined {
  if (setup.reachOnce || (setup.trapped && guide?.once)) return 'playedOnce';
  const count = mistake && personCount(mistake);
  const passed = setup.left?.games === 1 || (count?.of === 1 && !count.games);
  return passed ? 'passedOnce' : undefined;
}
