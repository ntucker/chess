import { Endpoint, Query, schema } from '@data-client/rest';

import type { Uci } from '@/lesson/lesson';
import { lineKeys, type LiveShares } from '@/lesson/select';
import { MIN_GAMES } from '@/lesson/share';
import { maiaForBand } from '@/maia/ratings';
import { repliesFrom } from '@/opportunity/walk';

import { askCounts, COUNTS_EXPIRY_MS, ExplorerCounts } from './explorer';
import { getMaiaShares, MaiaEstimate } from './maia';

/** The counts as replies: thin where fewer than `MIN_GAMES` games reach their position. */
const replies = ({
  position,
  counts,
  total,
}: Pick<ExplorerCounts, 'position' | 'counts' | 'total'>) =>
  repliesFrom(position, counts, MIN_GAMES, total);

/**
 * How often lichess players in `band` (`RATING_BANDS`) play each move where
 * `line` (UCI, from the starting position) leads: the explorer's counts, or
 * where too few games reach the position (`MIN_GAMES`), Maia's estimate for
 * the band (`maiaForBand`), so a share never comes from a handful of games.
 * The board's questions share one lane of the explorer (`AskLichess`): one
 * that waits while the board moves on is dropped (`Superseded`). It fails
 * while nobody is signed in with lichess (`askCounts`).
 *
 * ```ts
 * const { data } = useDLE(getBandShares, 1400, ['e2e4', 'c7c6']);
 * data?.shares.d2d4; // d4's share, from 0 to 1
 * data?.source; // { from: 'lichess', band: 1400 } or { from: 'maia', rating: 1500 }
 * ```
 */
export const getBandShares = new Endpoint(
  async (band: number, line: readonly Uci[]) => {
    const counts = await askCounts(band, lineKeys(line).at(-1)!, 'board');
    if (!replies(counts).thin) return { counts };
    return { counts, estimate: await getMaiaShares(maiaForBand(band), line) };
  },
  {
    name: 'getBandShares',
    schema: new Query(
      // A schema.Object, not a literal: Query normalizes through its schema's own normalize.
      new schema.Object({ counts: ExplorerCounts, estimate: MaiaEstimate }),
      ({ counts, estimate }): LiveShares | undefined => {
        if (!counts) return undefined;
        const { shares, thin } = replies(counts);
        if (!thin) return { shares, source: { from: 'lichess', band: counts.band } };
        return (
          estimate && { shares: estimate.shares, source: { from: 'maia', rating: estimate.rating } }
        );
      },
    ),
    dataExpiryLength: COUNTS_EXPIRY_MS,
  },
);
