import type { Uci } from '@/lesson/lesson';
import type { TrapStep } from '@/lesson/opportunityGuide';
import { asksShares } from '@/lesson/rowShares';
import { type Candidate, explorerBand } from '@/lesson/select';
import type { TheirGames } from '@/lesson/view';
import type { Opponent } from '@/opponent/opponent';

import { useLichessShares } from './useLichessShares';

/**
 * With a lichess account, the shares of the `rows` a list shows after `line`
 * that the lesson counts no games for (Stockfish's, the opportunities', a
 * lone guide move's), where the list would show them (`asksShares`). The
 * openings being picked (`picking`) list without counts, in the index's order
 * (`openingsLesson`), so none is asked there; nor before the deferred step
 * sources are in (`stepsReady`), which say which rows are traps' counted replies.
 */
export function useListShares({
  line,
  opponent,
  picking,
  stepsReady,
  rows,
  steps,
  theirs,
}: {
  readonly line: readonly Uci[];
  readonly opponent: Opponent;
  readonly picking: boolean;
  readonly stepsReady: boolean;
  readonly rows: readonly Candidate[];
  readonly steps?: ReadonlyMap<Uci, TrapStep>;
  readonly theirs?: TheirGames;
}) {
  return useLichessShares(
    line,
    explorerBand(opponent),
    !picking && stepsReady && asksShares(rows, { steps, theirs }),
  );
}
