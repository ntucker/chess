import { type Color, moverAt } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import { shuffled } from '@/shuffled';

import { prepareInput, slotsPlayedFirst } from '../maia';
import { layWeights, networkFileBytes, readNetworkFile } from '../network';
import type { GradientNetwork } from './gradient';

/** The moves to learn from a game: those of the player who had `side`. */
export interface LearnedGame {
  readonly side: Color;
  /** Both sides' moves from the start. */
  readonly moves: readonly Uci[];
}

/** What a network learns. */
export interface Tuning {
  /** One that counts twice is there twice; their order doesn't matter. */
  readonly games: readonly LearnedGame[];
}

/** A move they made, and the line that led to it. */
interface LearnedMove {
  readonly line: readonly Uci[];
  readonly played: Uci;
}

/** How many moves each step learns from: with fewer, as many moves teach more, but steps jump about. */
const BATCH = 64;

/** How far each weight moves in a step, about, once the rate has climbed. */
const RATE = 2e-4;

/** The part of the steps over which the rate climbs to its full size, before it falls to nothing. */
const CLIMB = 0.1;

/** How far it goes from the network it started as to what it learned: all the way, it is too sure of itself. */
const REACH = 0.8;

/**
 * Tunes the network in the .bin file `network` to the moves of one player: as
 * Maia learned to play like people of a rating, it goes on to learn to play
 * like them. Every weight changes, by the gradient of the played move's
 * logarithm, in the steps of the Adam method (https://arxiv.org/abs/1412.6980),
 * and then goes back part of the way (`REACH`).
 * Returns a .bin file, without a value head: the network judges positions no
 * better for it. It runs for minutes, telling `onProgress` how far it is, from
 * 0 to 1, so it belongs in a worker.
 */
export function tune(
  { weights, gradient, learn }: GradientNetwork,
  network: ArrayBuffer | Uint8Array,
  { games }: Tuning,
  onProgress: (done: number) => void,
): ArrayBuffer {
  const maia = readNetworkFile(network);
  const tuned = layWeights(maia, weights);

  const moves = games.flatMap(movesToLearn);
  // Each step takes a whole batch: the last one's rest are moves it had.
  const steps = Math.ceil(moves.length / BATCH);
  const takeStep = adam(weights, gradient);
  let queue: LearnedMove[] = [];
  for (let step = 0; step < steps; step++) {
    gradient.fill(0);
    for (let i = 0; i < BATCH; i++) {
      if (!queue.length) queue = shuffled(moves);
      const { line, played } = queue.pop()!;
      const { pos, planes } = prepareInput(line);
      learn(planes, slotsPlayedFirst(pos, played));
    }
    takeStep(RATE * paceAt((step + 1) / (steps + 1)), BATCH);
    onProgress((step + 1) / steps);
  }

  tuned.tensors.forEach((tensor, i) => goPartway(tensor, maia.tensors[i]));
  return networkFileBytes(tuned);
}

/** Leaves `weights` only `REACH` of the way from what they were `before`. */
function goPartway(weights: Float32Array, before: Float32Array) {
  for (let i = 0; i < weights.length; i++) {
    weights[i] = before[i] + REACH * (weights[i] - before[i]);
  }
}

const movesToLearn = ({ side, moves }: LearnedGame): readonly LearnedMove[] =>
  moves.flatMap((played, ply) =>
    moverAt(ply) === side ? [{ line: moves.slice(0, ply), played }] : [],
  );

/** How much of the full rate a step takes, `done` of the way through: it climbs, then falls along half a cosine wave. */
const paceAt = (done: number) =>
  done < CLIMB ? done / CLIMB : (1 + Math.cos((Math.PI * (done - CLIMB)) / (1 - CLIMB))) / 2;

/** Adam's memory of the gradients before, and its smallest divisor. */
const MEAN_KEPT = 0.9;
const SQUARE_KEPT = 0.999;
const EPSILON = 1e-8;

/** Moves `weights` against `gradient`, a sum over `count` moves, by about `rate` each: further the steadier its gradient was. */
function adam(weights: Float32Array, gradient: Float32Array) {
  const mean = new Float32Array(weights.length);
  const square = new Float32Array(weights.length);
  let step = 0;
  return (rate: number, count: number) => {
    step += 1;
    // Both start at 0, which these make up for.
    const meanScale = 1 / (1 - MEAN_KEPT ** step);
    const squareScale = 1 / (1 - SQUARE_KEPT ** step);
    for (let i = 0; i < weights.length; i++) {
      const g = gradient[i] / count;
      mean[i] = MEAN_KEPT * mean[i] + (1 - MEAN_KEPT) * g;
      square[i] = SQUARE_KEPT * square[i] + (1 - SQUARE_KEPT) * g * g;
      weights[i] -= (rate * mean[i] * meanScale) / (Math.sqrt(square[i] * squareScale) + EPSILON);
    }
  };
}
