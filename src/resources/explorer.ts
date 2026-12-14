import { Endpoint, Entity, Query } from '@data-client/rest';

import type { PositionKey } from '@/lesson/lesson';
import { MIN_GAMES } from '@/lesson/share';
import { ExplorerRefusal, pacedExplorer, recordedCounts } from '@/lichess/explorer';
import { type MoveCounts, repliesFrom } from '@/opportunity/walk';

import { lichessToken } from './accounts';

/** Every request the app sends the explorer, at lichess's pace (`pacedExplorer`). */
const askLichess = pacedExplorer();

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
 * The lichess explorer's counts at the position `key` in the rating band
 * `band` (`RATING_BANDS`), its moves as lesson files write them, asked with
 * the signed-in account's token. It fails when nobody is signed in, since
 * the explorer refuses requests without a token. Counts change slowly, so an
 * answer is kept for a day. A refusal (`ExplorerRefusal`, which signs out on
 * a 401: `LichessTokens`) is passed on only while the token it refused is
 * still the saved one: a request that waited while the learner signed in
 * again asks again with the new token, so it neither signs out the new
 * account nor fails for it.
 *
 * ```ts
 * const { counts, total } = await ctrl.fetch(getExplorerCounts, 1400, key);
 * ```
 */
export const getExplorerCounts = new Endpoint(
  async (band: number, key: PositionKey) => {
    // Ends with an answer, or a failure for the token saved now (or for none).
    for (;;) {
      const token = lichessToken();
      if (!token) throw new Error('Sign in with lichess to ask its explorer');
      try {
        const { counts, total } = await askLichess(key, band, token);
        return { band, position: key, counts: recordedCounts(key, counts), total };
      } catch (error) {
        if (!(error instanceof ExplorerRefusal) || lichessToken() === token) throw error;
      }
    }
  },
  { name: 'getExplorerCounts', schema: ExplorerCounts, dataExpiryLength: 24 * 60 * 60 * 1000 },
);

/**
 * The explorer's counts at `{ band, position }` as replies (`repliesFrom`):
 * thin where fewer than `MIN_GAMES` games reach the position. Undefined until
 * `getExplorerCounts` has answered there.
 *
 * ```ts
 * const replies = useQuery(explorerReplies, { band: 1400, position: key });
 * ```
 */
export const explorerReplies = new Query(ExplorerCounts, ({ position, counts, total }) =>
  repliesFrom(position, counts, MIN_GAMES, total),
);
