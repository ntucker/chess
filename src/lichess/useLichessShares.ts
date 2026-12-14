import { useCache, useController, useDLE, useQuery } from '@data-client/react';
import { useEffect, useMemo, useRef } from 'react';

import { useSettled } from '@/components/useSettled';
import { useInFront } from '@/context/inFront';
import type { PositionKey, Uci } from '@/lesson/lesson';
import type { LiveShares } from '@/lesson/select';
import { maiaForBand } from '@/maia/ratings';
import { getAccounts } from '@/resources/accounts';
import { explorerReplies, getExplorerCounts } from '@/resources/explorer';
import { getMaiaShares } from '@/resources/maia';

/** How long the board stays on a position before lichess is asked about it, so stepping through a line asks only where it stops. */
export const SETTLE_MS = 600;

/**
 * How often lichess players in `band` (`RATING_BANDS`) play each move at
 * `key`, the position `line` reaches, from lichess's explorer with the
 * signed-in account: undefined until it answers, while signed out, and
 * unless `wanted`. Where too few of the band's games reach the position,
 * Maia's estimate for the band stands in, as in the finder
 * (`estimateSource`). It asks only while its screen is in front, and about a
 * position the board moved to only once it has stayed there `SETTLE_MS`,
 * since lichess answers one request every 2.5 s (`pacedExplorer`). One
 * question waits at a time: positions the board rests on meanwhile aren't
 * asked, only the one it is on when the answer comes.
 */
export function useLichessShares(
  line: readonly Uci[],
  key: PositionKey,
  band: number,
  wanted: boolean,
): LiveShares | undefined {
  const ctrl = useController();
  const inFront = useInFront();
  const settled = useSettled(key, SETTLE_MS) === key;
  const signedIn = !!useDLE(getAccounts).data?.lichess;
  const reads = wanted && signedIn;
  const replies = useQuery(explorerReplies, ...(reads ? [{ band, position: key }] : [null]));
  const thin = replies?.thin === true;
  const rating = maiaForBand(band);
  const estimated = useCache(getMaiaShares, ...(thin ? ([rating, line] as const) : [null]));
  // Whether a question waits for its answer, and the question to ask once it comes:
  // the latest the board rested on meanwhile.
  const waiting = useRef(false);
  const queued = useRef<(() => Promise<unknown>) | undefined>(undefined);
  // An effect, not useFetch, which fetches during render: the web export pre-renders screens.
  useEffect(() => {
    if (!reads || !inFront || !settled) return;
    const ask = () =>
      thin
        ? ctrl.fetchIfStale(getMaiaShares, rating, line)
        : ctrl.fetchIfStale(getExplorerCounts, band, key);
    const answered = () => {
      waiting.current = false;
      const question = queued.current;
      queued.current = undefined;
      if (question) send(question);
    };
    const send = (question: () => Promise<unknown>) => {
      waiting.current = true;
      question().then(answered, answered);
    };
    if (waiting.current) queued.current = ask;
    else send(ask);
    // Left, or moved on: nothing more to ask here until the effect runs again.
    return () => {
      queued.current = undefined;
    };
  }, [ctrl, reads, inFront, settled, thin, band, key, rating, line]);
  // The same shares while the answers are, so the rows built from them hold through re-renders.
  return useMemo((): LiveShares | undefined => {
    if (!replies) return undefined;
    if (!thin) return { shares: replies.shares, source: { from: 'lichess', band } };
    return estimated && { shares: estimated, source: { from: 'maia', rating } };
  }, [replies, thin, estimated, band, rating]);
}
