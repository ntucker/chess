import { type Color, moverAt } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import { prepareInput, slotsPlayedFirst } from '../maia';
import { networkFileBytes, readNetworkFile } from '../network';
import type { GradientNetwork } from './gradient';

/** The moves to learn from a game: those of the player who had `side`. */
export interface LearnedGame {
  readonly side: Color;
  /** Both sides' moves from the start. */
  readonly moves: readonly Uci[];
}

/** What a network learns, and how hard. */
export interface Tuning {
  readonly games: readonly LearnedGame[];
  /** How many times it goes through all the moves. */
  readonly passes: number;
  /** How far each weight moves in a step at most. */
  readonly rate: number;
}

/** A move they made, and the line that led to it. */
interface LearnedMove {
  readonly line: readonly Uci[];
  readonly played: Uci;
}

/** How many moves each step learns from: with fewer, as many moves teach more, but steps jump about. */
const BATCH = 64;

/** The part of the steps over which the rate climbs to its full size, before it falls to nothing. */
const CLIMB = 0.1;

/**
 * Tunes the network in the .bin file `network` to the moves of one player: as
 * Maia learned to play like people of a rating, it goes on to learn to play
 * like them. Every weight changes, by the gradient of the played move's
 * logarithm, in the steps of the Adam method (https://arxiv.org/abs/1412.6980).
 * Returns a .bin file, without a value head: the network judges positions no
 * better for it. It runs for minutes, telling `onProgress` how far it is, from
 * 0 to 1, so it belongs in a worker.
 */
export function tune(
  { weights, gradient, learn }: GradientNetwork,
  network: ArrayBuffer | Uint8Array,
  { games, passes, rate }: Tuning,
  onProgress: (done: number) => void,
): ArrayBuffer {
  const { blocks, tensors } = readNetworkFile(network);
  const learned = tensors.slice(0, tensorsBeforeValue(blocks));
  let at = 0;
  for (const tensor of learned) {
    weights.set(tensor, at);
    at += tensor.length;
  }
  if (at !== weights.length) throw new Error("The network isn't of the shape the tuner knows");

  const moves = games.flatMap(movesToLearn);
  const steps = Math.ceil((moves.length * passes) / BATCH);
  const takeStep = adam(weights, gradient);
  const next = shuffledOver(moves);
  for (let step = 0; step < steps; step++) {
    gradient.fill(0);
    for (let i = 0; i < BATCH; i++) {
      const { line, played } = next();
      const { pos, planes } = prepareInput(line);
      learn(planes, slotsPlayedFirst(pos, played));
    }
    takeStep(rate * paceAt((step + 1) / (steps + 1)), BATCH);
    onProgress((step + 1) / steps);
  }

  at = 0;
  const tuned = learned.map(({ length }) => weights.slice(at, (at += length)));
  return networkFileBytes({ hasValue: false, blocks, tensors: tuned });
}

/** The input's layer, each block's two and its four tensors of dense layers, and the policy head's two: a layer is two tensors. */
const tensorsBeforeValue = (blocks: number) => 2 + blocks * 8 + 4;

const movesToLearn = ({ side, moves }: LearnedGame): readonly LearnedMove[] =>
  moves.flatMap((played, ply) =>
    moverAt(ply) === side ? [{ line: moves.slice(0, ply), played }] : [],
  );

/** How much of the full rate a step takes, `done` of the way through: it climbs, then falls along half a cosine wave. */
const paceAt = (done: number) =>
  done < CLIMB ? done / CLIMB : (1 + Math.cos((Math.PI * (done - CLIMB)) / (1 - CLIMB))) / 2;

/** Gives `all` in a random order, one a call, then again in another. */
function shuffledOver<T>(all: readonly T[]): () => T {
  const order = [...all];
  let left = 0;
  return () => {
    if (!left) left = order.length;
    // Each of those left is as likely, and moves out of their way.
    const pick = Math.floor(Math.random() * left);
    left -= 1;
    [order[pick], order[left]] = [order[left], order[pick]];
    return order[left];
  };
}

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
