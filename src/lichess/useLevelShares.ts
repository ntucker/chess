import { useDLE, useFetch, useQuery } from '@data-client/react';

import { useInFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import { explorerBand, missesLevel } from '@/lesson/select';
import type { LessonView } from '@/lesson/view';
import { maiaForBand } from '@/maia/ratings';
import type { Opponent } from '@/opponent/opponent';
import type { LiveShares } from '@/opportunity/walk';
import { getLichessSignedIn } from '@/resources/accounts';
import { estimateKey, getMaiaShares } from '@/resources/maia';
import { queryMaiaShares } from '@/resources/replies';

import { useLichessShares } from './useLichessShares';

/**
 * How often players at the `opponent`'s level play each move where `line`
 * leads, to compare a person's moves with (`againstPerson`): asked for only
 * where `view` counts that person's games and misses some of these (`missesLevel`). From lichess, or while signed out,
 * from Maia's network for the level, which needs no account.
 */
export function useLevelShares(
  view: LessonView | undefined,
  line: readonly Uci[],
  opponent: Opponent,
): LiveShares | undefined {
  const wanted = !!view?.theirs && missesLevel(view.candidates);
  const band = explorerBand(opponent);
  const lichess = useLichessShares(line, band, wanted);

  const inFront = useInFront();
  const signedOut = useDLE(getLichessSignedIn).data === false;
  const key = wanted && signedOut ? estimateKey(maiaForBand(band), line) : null;
  useFetch(getMaiaShares, inFront ? key : null);
  const maia = useQuery(queryMaiaShares, key);
  return lichess ?? maia;
}
