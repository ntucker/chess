import { Endpoint, Entity, Query } from '@data-client/rest';

import type { PositionKey } from '@/lesson/lesson';
import { ExplorerRefusal, pacedExplorer, recordedCounts } from '@/lichess/explorer';
import { explorerReplies, type MoveCounts } from '@/opportunity/walk';

import { lichessToken } from './accounts';

/** Every request the app sends the explorer, at lichess's pace (`pacedExplorer`). */
const askLichess = pacedExplorer();

/** What names one record of the explorer's counts (`ExplorerCounts`). */
interface CountsKey {
  readonly band: number;
  readonly position: PositionKey;
}

/**
 * What lichess players in `band` played at `position`: games per move, and
 * the games reaching it. One record per band and position.
 */
export class ExplorerCounts extends Entity {
  readonly band: number = 0;
  readonly position: PositionKey = '';
  readonly counts: MoveCounts = {};
  readonly total: number = 0;

  pk() {
    return `${this.band} ${this.position}`;
  }

  static key = 'ExplorerCounts';
}

/**
 * The replies the counts in the store give (`explorerReplies`), whichever
 * endpoint asked for them.
 *
 * ```ts
 * const replies = useQuery(queryExplorerReplies, { band: 1400, position });
 * replies?.shares.e7e5; // e7e5's share, from 0 to 1
 * ```
 */
export const queryExplorerReplies = new Query(ExplorerCounts, (counts) =>
  explorerReplies(counts.position, counts),
);

/**
 * The lichess explorer's counts at `position` in the rating band `band`
 * (`RATING_BANDS`), its moves as lesson files write them, asked with
 * the signed-in account's token, in `lane` if given (`AskLichess`). It fails
 * when nobody is signed in, since the explorer refuses requests without a
 * token. A refusal (`ExplorerRefusal`, which signs out on a 401:
 * `LichessTokens`) is passed on only while the token it refused is still
 * the saved one: a request that waited while the learner signed in again
 * asks again with the new token, so it neither signs out the new account
 * nor fails for it.
 */
async function askCounts({ band, position }: CountsKey, lane?: string) {
  // Ends with an answer, or a failure for the token saved now (or for none).
  for (;;) {
    const token = lichessToken();
    if (!token) throw new Error('Sign in with lichess to ask its explorer');
    try {
      const { counts, total } = await askLichess(position, band, token, lane);
      return { band, position, counts: recordedCounts(position, counts), total };
    } catch (error) {
      if (!(error instanceof ExplorerRefusal) || lichessToken() === token) throw error;
    }
  }
}

/**
 * The explorer's counts at `position` in `band` (`askCounts`), kept for a
 * day, since they change slowly. Its argument is the record's key, so counts
 * any endpoint put in the store answer it.
 *
 * ```ts
 * const { counts, total } = await ctrl.fetch(getExplorerCounts, { band: 1400, position });
 * ```
 */
export const getExplorerCounts = new Endpoint((at: CountsKey) => askCounts(at), {
  name: 'getExplorerCounts',
  schema: ExplorerCounts,
  dataExpiryLength: 24 * 60 * 60 * 1000,
});

/**
 * `getExplorerCounts` for where the board stands: its questions share a lane
 * of the explorer (`AskLichess`), so one that waits while the board moves on
 * is dropped (`Superseded`), and asked again if something still reads it
 * (`LichessTokens`). It has the same name, so the two are one question in the
 * store: asked by both at once, it is sent once.
 */
export const getBoardCounts = getExplorerCounts.extend({
  name: getExplorerCounts.name,
  fetch: (at: CountsKey) => askCounts(at, 'board'),
});
