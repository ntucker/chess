import type { Evaluation } from '@/evaluation/evaluation';
import type { Uci } from '@/lesson/lesson';

import { bestMove, evaluation, moveShares, prepareInput } from './maia';
import { maiaNetwork, type NetworkSource } from './models';
import type { MaiaRating } from './ratings';
import { runNetwork } from './runNetwork';

// The rules run here; the network runs off the main thread, so the app keeps
// responding meanwhile.

/**
 * Maia's move after `line` (UCI moves from the starting position), in UCI
 * with castling as the king taking its rook (`e1h1`).
 */
export async function maiaMove(rating: MaiaRating, line: readonly string[]): Promise<string> {
  const { pos, planes } = prepareInput(line);
  return bestMove(pos, (await runNetwork(maiaNetwork(rating), planes)).policy);
}

/** What Maia expects of people in a position. */
export interface Expectation {
  /** How often they play each legal move (`moveShares`). */
  readonly shares: Readonly<Record<Uci, number>>;
  /** What the position is like, to compare it with others (`NetworkOutput`). */
  readonly fingerprint: Float32Array;
}

/** What Maia expects of people of `rating` after `line`. */
export const maiaExpects = (rating: MaiaRating, line: readonly string[]): Promise<Expectation> =>
  networkExpects(maiaNetwork(rating), line);

/** What `network` expects of those it learned from after `line`. Only fingerprints of one network compare. */
export async function networkExpects(
  network: NetworkSource,
  line: readonly string[],
): Promise<Expectation> {
  const { pos, planes } = prepareInput(line);
  const { policy, fingerprint } = await runNetwork(network, planes);
  return { shares: moveShares(pos, policy), fingerprint };
}

/** How the position after `line` stands, as Maia judges it. */
export async function maiaEvaluation(
  rating: MaiaRating,
  line: readonly string[],
): Promise<Evaluation> {
  const { pos, planes } = prepareInput(line);
  const { wdl } = await runNetwork(maiaNetwork(rating), planes);
  if (!wdl) throw new Error(`Maia ${rating} has no value head to judge positions with`);
  return evaluation(pos, wdl);
}
