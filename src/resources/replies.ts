import { type Controller, type State, useFetch } from '@data-client/react';
import { Query } from '@data-client/rest';

import { useInFront } from '@/context/inFront';
import type { LiveShares } from '@/lesson/select';
import type { MaiaRating } from '@/maia/ratings';
import {
  explorerReplies,
  type ReplySource,
  type SourceReplies,
  type Spot,
} from '@/opportunity/walk';

import { ExplorerCounts, getExplorerCounts, queryExplorerReplies } from './explorer';
import { estimateKey, getMaiaShares, MaiaEstimate, queryMaiaReplies } from './maia';

// How a position is replied to, from lichess's counts (`explorer.ts`) or
// Maia's estimate (`maia.ts`): the finder reads one `ReplySource` at a time,
// the lesson list both at once.

/**
 * How often lichess players in a band play each move at a position, as far as
 * the store knows: the explorer's counts, or where too few games reach the
 * position (`SourceReplies.thin`), Maia's estimate, so a share never comes
 * from a handful of games. Its argument names both records.
 *
 * ```ts
 * const live = useQuery(queryBandShares, { band, position, ...estimateKey(rating, line) });
 * live?.shares.d2d4; // d4's share, from 0 to 1
 * live?.source; // { from: 'lichess', band: 1400 } or { from: 'maia', rating: 1500 }
 * ```
 */
export const queryBandShares = new Query(
  { counts: ExplorerCounts, estimate: MaiaEstimate },
  ({ counts, estimate }): LiveShares | undefined => {
    if (!counts) return undefined;
    const { shares, thin } = explorerReplies(counts.position, counts);
    if (!thin) return { shares, source: { from: 'lichess', band: counts.band } };
    return (
      estimate && { shares: estimate.shares, source: { from: 'maia', rating: estimate.rating } }
    );
  },
);

const countsAt = (band: number, { key }: Spot) => ({ band, position: key });
const estimateAt = (rating: MaiaRating, { line }: Spot) => estimateKey(rating, line);

/** The replies from `source` at `spot`, if the store has them. */
export const storedReplies = (
  ctrl: Controller,
  source: ReplySource,
  spot: Spot,
  state: State<unknown>,
): SourceReplies | undefined =>
  source.from === 'maia'
    ? ctrl.get(queryMaiaReplies, estimateAt(source.rating, spot), state)
    : ctrl.get(queryExplorerReplies, countsAt(source.band, spot), state);

/** Why asking `source` for its replies at `spot` failed, when it did. */
export const repliesError = (
  ctrl: Controller,
  source: ReplySource,
  spot: Spot,
  state: State<unknown>,
) =>
  source.from === 'maia'
    ? ctrl.getError(getMaiaShares, estimateAt(source.rating, spot), state)
    : ctrl.getError(getExplorerCounts, countsAt(source.band, spot), state);

/** Forgets that asking `source` for its replies at `spot` failed, so they are asked for again. */
export const forgetRepliesError = (ctrl: Controller, source: ReplySource, spot: Spot) =>
  source.from === 'maia'
    ? ctrl.invalidate(getMaiaShares, estimateAt(source.rating, spot))
    : ctrl.invalidate(getExplorerCounts, countsAt(source.band, spot));

/**
 * Asks `asked`'s source for its replies at a spot unless the store has them,
 * while its screen is in front (`useInFront`). Undefined asks for nothing.
 */
export function useAskReplies(
  asked: { readonly source: ReplySource; readonly spot: Spot } | undefined,
) {
  const inFront = useInFront();
  const { source, spot } = (inFront && asked) || {};
  useFetch(
    getExplorerCounts,
    spot && source?.from === 'lichess' ? countsAt(source.band, spot) : null,
  );
  useFetch(getMaiaShares, spot && source?.from === 'maia' ? estimateAt(source.rating, spot) : null);
}
