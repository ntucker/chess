import { useDLE } from '@data-client/react';

import { useInFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import type { LiveShares } from '@/lesson/select';
import { getLichessSignedIn } from '@/resources/accounts';
import { getBandShares } from '@/resources/bandShares';

/**
 * How often lichess players in `band` play each move where `line` leads
 * (`getBandShares`): undefined until lichess answers, while signed out,
 * unless `wanted`, and while the screen is behind another.
 */
export function useLichessShares(
  line: readonly Uci[],
  band: number,
  wanted: boolean,
): LiveShares | undefined {
  const inFront = useInFront();
  const signedIn = useDLE(getLichessSignedIn).data;
  return useDLE(getBandShares, ...(wanted && signedIn && inFront ? [band, line] : [null])).data;
}
