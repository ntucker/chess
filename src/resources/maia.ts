import { Endpoint, Entity, Query } from '@data-client/rest';

import type { Uci } from '@/lesson/lesson';
import { maiaMove, maiaShares } from '@/maia/engine';
import { MAIA_RATINGS, type MaiaRating } from '@/maia/ratings';
import { maiaReplies } from '@/opportunity/walk';

// Maia (https://www.maiachess.com) is a neural network trained to play like
// people of a given rating rather than to play the best move. Its networks
// ship with the app and run on the device, off the main thread
// (src/maia/engine.ts).

/**
 * Maia's move (UCI, like `e7e5`) after the moves played so far (UCI, from the
 * starting position).
 *
 * ```ts
 * const uci = await ctrl.fetch(getMaiaMove, 1500, ['e2e4']);
 * ```
 */
export const getMaiaMove = new Endpoint(maiaMove, {
  name: 'getMaiaMove',
  // Maia plays the move its network rates highest, so a position's answer
  // never changes. A failure goes stale at once (after the millisecond it
  // came in), so the next ask tries again.
  dataExpiryLength: Infinity,
  errorExpiryLength: 0,
});

/** What names one of Maia's estimates (`MaiaEstimate`): the network, and the moves played so far, joined by spaces. */
interface EstimateKey {
  readonly rating: MaiaRating;
  readonly moves: string;
}

/** The estimate of the network for `rating` after `line` (UCI, from the starting position). */
export const estimateKey = (rating: MaiaRating, line: readonly Uci[]): EstimateKey => ({
  rating,
  moves: line.join(' '),
});

/**
 * How often Maia expects people rated about `rating` to play each legal move
 * after `moves` (UCI, from the starting position, joined by spaces), adding
 * up to 1. One record per rating and line.
 */
export class MaiaEstimate extends Entity {
  readonly rating: MaiaRating = MAIA_RATINGS[0];
  readonly moves: string = '';
  readonly shares: Readonly<Record<Uci, number>> = {};

  pk() {
    return `${this.rating} ${this.moves}`;
  }

  static key = 'MaiaEstimate';
}

/** The replies Maia's estimate in the store gives (`maiaReplies`). */
export const queryMaiaReplies = new Query(MaiaEstimate, ({ shares }) => maiaReplies(shares));

/**
 * Maia's estimate (`MaiaEstimate`): the replies where no lichess counts are
 * at hand. Its argument is the record's key (`estimateKey`).
 *
 * ```ts
 * const { shares } = await ctrl.fetch(getMaiaShares, estimateKey(1400, ['e2e4']));
 * shares.e7e5; // e7e5's share, from 0 to 1
 * ```
 */
export const getMaiaShares = new Endpoint(
  async ({ rating, moves }: EstimateKey) => ({
    rating,
    moves,
    shares: await maiaShares(rating, moves ? moves.split(' ') : []),
  }),
  {
    name: 'getMaiaShares',
    schema: MaiaEstimate,
    // The network's answer for a position never changes. A failure keeps the
    // default expiry: stale at once, `useFetch` would ask again as it shows.
    dataExpiryLength: Infinity,
  },
);
