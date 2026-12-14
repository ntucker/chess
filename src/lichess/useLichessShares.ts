import { useCache, useDLE, useFetch } from '@data-client/react';

import { useInFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import type { LiveShares } from '@/lesson/select';
import { getLichessSignedIn } from '@/resources/accounts';
import { getBandShares } from '@/resources/bandShares';

/**
 * How often lichess players in `band` play each move where `line` leads
 * (`getBandShares`): undefined until lichess answers, while signed out, and
 * unless `wanted`. It asks only while its screen is in front. The web export
 * pre-renders signed out, so it never asks.
 */
export function useLichessShares(
  line: readonly Uci[],
  band: number,
  wanted: boolean,
): LiveShares | undefined {
  const inFront = useInFront();
  const signedIn = useDLE(getLichessSignedIn).data;
  const reads = wanted && signedIn;
  useFetch(getBandShares, ...(reads && inFront ? [band, line] : [null]));
  return useCache(getBandShares, ...(reads ? [band, line] : [null]));
}
