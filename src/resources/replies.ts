import { type Controller, type State, useFetch } from '@data-client/react';
import { Query } from '@data-client/rest';

import { useInFront } from '@/context/inFront';
import type { PositionKey } from '@/lesson/lesson';
import { mistakesMade } from '@/maia/ratings';
import {
  type LiveShares,
  maiaReplies,
  personReplies,
  type ReplySource,
  repliesFrom,
  type SourceReplies,
  type Spot,
} from '@/opportunity/walk';
import { playedAt } from '@/profile/moves';
import { gamesAt, type PersonChoice } from '@/profile/person';

import { countsKey, ExplorerCounts, getExplorerCounts } from './explorer';
import { estimateKey, getMaiaShares, MaiaEstimate } from './maia';
import { getPerson, PersonProfile } from './profiles';

// How a position is replied to, from lichess's counts (`explorer.ts`), Maia's
// estimate (`maia.ts`) or one person's games (`profiles.ts`): the finder reads
// one `ReplySource` at a time, the lesson list lichess's and Maia's at once.

/**
 * The replies the explorer's counts give (`repliesFrom`). Its schema is an
 * object since Data Client keeps a query's result only then: the finder reads
 * every position again at each change of the store.
 */
const queryExplorerReplies = new Query(
  { counts: ExplorerCounts },
  ({ counts }) => counts && repliesFrom(counts.position, counts),
);

/** The replies Maia's estimate gives (`maiaReplies`). */
const queryMaiaReplies = new Query(MaiaEstimate, ({ shares, rating }) =>
  maiaReplies(shares, rating),
);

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
    const { shares, thin } = repliesFrom(counts.position, counts);
    if (!thin) return { thin, live: { shares, source: { from: 'lichess', band: counts.band } } };
    return {
      thin,
      live: estimate && maiaLive(estimate),
    };
  },
);

/** How often players at a rating play each move, by Maia's estimate alone, for one signed out of lichess. An object, as `queryExplorerReplies`'s schema. */
export const queryMaiaShares = new Query(
  { estimate: MaiaEstimate },
  ({ estimate }): LiveShares | undefined => estimate && maiaLive(estimate),
);

const maiaLive = ({ shares, rating }: MaiaEstimate): LiveShares => ({
  shares,
  mistakesMade: mistakesMade(rating),
  source: { from: 'maia', rating },
});

/** The replies that a person's own games, those that count, give (`personReplies`) at `position`. */
const queryPersonReplies = new Query(
  { person: PersonProfile },
  ({ person }, { speed, position }: PersonChoice & { readonly position: PositionKey }) =>
    person && personReplies(playedAt(gamesAt(person.games, speed), position)),
);

/** Where the store keeps `source`'s replies at `spot`: the endpoint that asks for them, its key, and how they are read. */
function recordAt(source: ReplySource, { line, key: position }: Spot) {
  switch (source.from) {
    case 'maia': {
      const key = estimateKey(source.rating, line);
      return {
        endpoint: getMaiaShares,
        key,
        read: (ctrl: Controller, state: State<unknown>) => ctrl.get(queryMaiaReplies, key, state),
      };
    }
    case 'lichess': {
      const key = countsKey(source.band, position);
      return {
        endpoint: getExplorerCounts,
        key,
        read: (ctrl: Controller, state: State<unknown>) =>
          ctrl.get(queryExplorerReplies, key, state),
      };
    }
    case 'person':
      return {
        endpoint: getPerson,
        key: source,
        read: (ctrl: Controller, state: State<unknown>) =>
          ctrl.get(queryPersonReplies, { ...source, position }, state),
      };
  }
}

/** The replies from `source` at `spot`, if the store has them. */
export const storedReplies = (
  ctrl: Controller,
  source: ReplySource,
  spot: Spot,
  state: State<unknown>,
): SourceReplies | undefined => recordAt(source, spot).read(ctrl, state);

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
