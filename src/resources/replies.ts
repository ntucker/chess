import { type Controller, type State, useFetch } from '@data-client/react';
import { Query } from '@data-client/rest';

import { useInFront } from '@/context/inFront';
import type { LiveShares } from '@/lesson/rowShares';
import {
  explorerReplies,
  maiaReplies,
  type ReplySource,
  type SourceReplies,
  type Spot,
} from '@/opportunity/walk';

import { countsKey, ExplorerCounts, getExplorerCounts } from './explorer';
import { estimateKey, getMaiaShares, MaiaEstimate } from './maia';

// How a position is replied to, from lichess's counts (`explorer.ts`) or
// Maia's estimate (`maia.ts`): the finder reads one `ReplySource` at a time,
// the lesson list both at once.

/**
 * The replies the explorer's counts give (`explorerReplies`). Its schema is an
 * object since Data Client keeps a query's result only then: the finder reads
 * every position again at each change of the store.
 */
const queryExplorerReplies = new Query(
  { counts: ExplorerCounts },
  ({ counts }) => counts && explorerReplies(counts.position, counts),
);

/** The replies Maia's estimate gives (`maiaReplies`). */
const queryMaiaReplies = new Query(MaiaEstimate, ({ shares }) => maiaReplies(shares));

/**
 * How often lichess players in a band play each move at a position (`live`),
 * as far as the store knows: the explorer's counts, or where too few games
 * reach the position (`thin`), Maia's estimate, so a share never comes from a
 * handful of games. Undefined without counts, and `live` while the estimate
 * is missing. Its argument names both records.
 *
 * ```ts
 * const at = { ...countsKey(band, position), ...estimateKey(rating, line) };
 * const { thin, live } = useQuery(queryBandShares, at) ?? {};
 * live?.shares.d2d4; // d4's share, from 0 to 1
 * live?.source; // { from: 'lichess', band: 1400 }, or { from: 'maia', rating: 1500 } if thin
 * ```
 */
export const queryBandShares = new Query(
  { counts: ExplorerCounts, estimate: MaiaEstimate },
  ({
    counts,
    estimate,
  }): { readonly thin: boolean; readonly live: LiveShares | undefined } | undefined => {
    if (!counts) return undefined;
    const { shares, thin } = explorerReplies(counts.position, counts);
    if (!thin) return { thin, live: { shares, source: { from: 'lichess', band: counts.band } } };
    return {
      thin,
      live: estimate && {
        shares: estimate.shares,
        source: { from: 'maia', rating: estimate.rating },
      },
    };
  },
);

/** What the store keeps `source`'s replies at `spot` by: the endpoint that asks for them, its key and the query. */
const recordAt = (source: ReplySource, { line, key }: Spot) =>
  source.from === 'maia'
    ? {
        endpoint: getMaiaShares,
        query: queryMaiaReplies,
        key: estimateKey(source.rating, line),
      }
    : {
        endpoint: getExplorerCounts,
        query: queryExplorerReplies,
        key: countsKey(source.band, key),
      };

/** The replies from `source` at `spot`, if the store has them. */
export function storedReplies(
  ctrl: Controller,
  source: ReplySource,
  spot: Spot,
  state: State<unknown>,
): SourceReplies | undefined {
  const { query, key } = recordAt(source, spot);
  return ctrl.get(query, key, state);
}

/** Why asking `source` for its replies at `spot` failed, when it did. */
export function repliesError(
  ctrl: Controller,
  source: ReplySource,
  spot: Spot,
  state: State<unknown>,
) {
  const { endpoint, key } = recordAt(source, spot);
  return ctrl.getError(endpoint, key, state);
}

/** Forgets that asking `source` for its replies at `spot` failed, so they are asked for again. */
export function forgetRepliesError(ctrl: Controller, source: ReplySource, spot: Spot) {
  const { endpoint, key } = recordAt(source, spot);
  return ctrl.invalidate(endpoint, key);
}

/** A question for `useAskReplies`: `source`'s replies at `spot`. */
export interface RepliesAsk {
  readonly source: ReplySource;
  readonly spot: Spot;
}

/**
 * Asks for the first four of `asks`, which the caller picks from the replies
 * the store lacks, while its screen is in front (`useInFront`). Four, since
 * each waits its turn: Maia's worker answers one after another, and lichess's
 * explorer one every 2.5 s (`pacedExplorer`), where the board's question
 * waits behind them.
 */
export function useAskReplies(asks: readonly RepliesAsk[]) {
  const [first, second, third, fourth] = useInFront() ? asks : [];
  useAsk(first);
  useAsk(second);
  useAsk(third);
  useAsk(fourth);
}

function useAsk(ask: RepliesAsk | undefined) {
  const record = ask && recordAt(ask.source, ask.spot);
  useFetch(record?.endpoint ?? getExplorerCounts, record?.key ?? null);
}
