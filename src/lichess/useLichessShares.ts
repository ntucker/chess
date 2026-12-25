import { useDLE, useFetch, useQuery } from '@data-client/react';

import { useInFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import { lineKeys, type LiveShares } from '@/lesson/select';
import { thinBy } from '@/lesson/share';
import { maiaForBand } from '@/maia/ratings';
import { getLichessSignedIn } from '@/resources/accounts';
import { countsKey, ExplorerCounts, getBoardCounts } from '@/resources/explorer';
import { estimateKey, getMaiaShares } from '@/resources/maia';
import { queryBandShares } from '@/resources/replies';

/**
 * How often lichess players in `band` play each move where `line` leads
 * (`queryBandShares`), Maia's network for the band (`maiaForBand`) estimating
 * where too few of its games lead there: undefined until the answers are in,
 * while signed out, and unless `wanted`. It asks only while its screen is in
 * front, and only for what the store lacks: the set-up finder's answers
 * serve too. The web export pre-renders signed out, so it never asks.
 */
export function useLichessShares(
  line: readonly Uci[],
  band: number,
  wanted: boolean,
): LiveShares | undefined {
  const inFront = useInFront();
  const signedIn = useDLE(getLichessSignedIn).data;
  const reads = wanted && !!signedIn;
  const counts = reads ? countsKey(band, lineKeys(line).at(-1)!) : null;
  const estimate = estimateKey(maiaForBand(band), line);
  useFetch(getBoardCounts, inFront ? counts : null);
  const thin = thinBy(useQuery(ExplorerCounts, counts)?.total);
  useFetch(getMaiaShares, inFront && thin ? estimate : null);
  return useQuery(queryBandShares, counts && { ...counts, ...estimate });
}
