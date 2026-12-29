import type { Evaluation } from '@/evaluation/evaluation';

import type { Expectation } from './maia';
import { maiaNetwork, type NetworkSource } from './models';
import type { MaiaRating } from './ratings';
import { runNetwork } from './runNetwork';

/**
 * Maia's move after `line` (UCI moves from the starting position), in UCI
 * with castling as the king taking its rook (`e1h1`).
 */
export async function maiaMove(rating: MaiaRating, line: readonly string[]): Promise<string> {
  const { move } = await runNetwork(maiaNetwork(rating), line);
  if (!move) throw new Error('Maia has no legal move');
  return move;
}

/** What Maia expects of people of `rating` after `line`. */
export const maiaExpects = (rating: MaiaRating, line: readonly string[]): Promise<Expectation> =>
  networkExpects(maiaNetwork(rating), line);

/** What `network` expects of those it learned from after `line`. */
export async function networkExpects(
  network: NetworkSource,
  line: readonly string[],
): Promise<Expectation> {
  const { shares, fingerprint } = await runNetwork(network, line);
  return { shares, fingerprint };
}

/** How the position after `line` stands, as Maia judges it. */
export async function maiaEvaluation(
  rating: MaiaRating,
  line: readonly string[],
): Promise<Evaluation> {
  const { evaluation } = await runNetwork(maiaNetwork(rating), line);
  if (!evaluation) throw new Error(`Maia ${rating} has no value head to judge positions with`);
  return evaluation;
}
