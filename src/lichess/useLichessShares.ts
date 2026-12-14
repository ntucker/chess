import { useCache, useController, useDLE } from '@data-client/react';
import { useEffect } from 'react';

import { useInFront } from '@/context/inFront';
import type { PositionKey, Uci } from '@/lesson/lesson';
import type { LiveShares } from '@/lesson/select';
import { MIN_GAMES } from '@/lesson/share';
import { maiaForBand } from '@/maia/ratings';
import { repliesFrom } from '@/opportunity/walk';
import { getAccounts } from '@/resources/accounts';
import { getExplorerCounts } from '@/resources/explorer';
import { getMaiaShares } from '@/resources/maia';

/** How long the board stays on a position before lichess is asked about it, so stepping through a line asks only where it stops. */
export const SETTLE_MS = 600;

/**
 * How often lichess players in `band` (`RATING_BANDS`) play each move at
 * `key`, the position `line` reaches, from lichess's explorer with the
 * signed-in account: undefined until it answers, while signed out, and
 * unless `wanted`. Where fewer than `MIN_GAMES` of the band's games reach
 * the position, Maia's estimate for the band (`maiaForBand`) stands in.
 * It asks only while its screen is in front and once the board has stayed
 * on the position `SETTLE_MS`, since lichess answers one request at a time.
 */
export function useLichessShares(
  line: readonly Uci[],
  key: PositionKey,
  band: number,
  wanted: boolean,
): LiveShares | undefined {
  const ctrl = useController();
  const inFront = useInFront();
  const signedIn = !!useDLE(getAccounts).data?.lichess;
  const reads = wanted && signedIn;
  const counted = useCache(getExplorerCounts, ...(reads ? ([band, key] as const) : [null]));
  const replies = counted && repliesFrom(key, counted.counts, MIN_GAMES, counted.total);
  const rating = maiaForBand(band);
  const estimated = useCache(
    getMaiaShares,
    ...(replies?.thin ? ([rating, line] as const) : [null]),
  );
  const asks = reads && inFront;
  const thin = replies?.thin === true;
  // An effect, not useFetch, which fetches during render: the web export pre-renders screens.
  useEffect(() => {
    if (!asks) return;
    if (thin) {
      void ctrl.fetchIfStale(getMaiaShares, rating, line);
      return;
    }
    const timer = setTimeout(() => void ctrl.fetchIfStale(getExplorerCounts, band, key), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [ctrl, asks, thin, band, key, rating, line]);
  if (!replies) return undefined;
  if (!replies.thin) return { shares: replies.shares, source: { from: 'lichess', band } };
  return estimated && { shares: estimated, source: { from: 'maia', rating } };
}
