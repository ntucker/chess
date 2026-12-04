/**
 * Maia in Node, for the finder host's Maia runs and estimates (./finderHost.ts):
 * the network the app ships, run on this thread, since a run asks one
 * position at a time and each answer takes a few milliseconds.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Uci } from '@/lesson/lesson';
import { moveShares, prepareInput } from '@/maia/maia';
import { forward, parseNetwork } from '@/maia/network';
import type { MaiaRating } from '@/maia/ratings';

const ROOT = join(__dirname, '../..');

/** Maia `rating`'s shares (`moveShares`) after a line of UCI moves from the starting position. */
export function nodeMaiaShares(rating: MaiaRating): (line: readonly Uci[]) => Record<Uci, number> {
  return (line) => {
    const { pos, planes } = prepareInput(line);
    return moveShares(pos, forward(network(rating), planes).policy);
  };
}

/** Each rating's network, read the first time a position asks for it. */
const networks = new Map<MaiaRating, ReturnType<typeof parseNetwork>>();
function network(rating: MaiaRating) {
  let parsed = networks.get(rating);
  if (!parsed) {
    parsed = parseNetwork(readFileSync(join(ROOT, `assets/maia/maia-${rating}.bin`)));
    networks.set(rating, parsed);
  }
  return parsed;
}
