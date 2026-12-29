/**
 * How the games that get somewhere on a walk's moves (`steeredChances`) get
 * there: how many, and whether they all go through a move one person played
 * in a single game (`Move.once`), who may not repeat it.
 */
import { ROUNDING } from '@/analysis/quality';
import type { PositionKey } from '@/lesson/lesson';

import type { Move, SteeredChances } from './walk';

/** Games on their way through the moves. */
export interface Flow {
  readonly share: number;
  /** The moves one person played once that all of them go through: without that game, none would. */
  readonly once: readonly Move[];
}

const ALL_GAMES: Flow = { share: 1, once: [] };

/** The part of `flow` that plays `move`: of all games, unless given one. */
export const through = (move: Move, flow: Flow = ALL_GAMES): Flow => ({
  share: flow.share * move.share,
  once: move.once ? [...flow.once, move] : flow.once,
});

/** Two flows that meet. */
export const meet = (a: Flow, b: Flow): Flow => ({
  share: a.share + b.share,
  once: a.once.filter((move) => b.once.includes(move)),
});

/** Adds `flow` to what `flows` holds at `key`. */
export function join<K>(flows: Map<K, Flow>, key: K, flow: Flow) {
  const before = flows.get(key);
  flows.set(key, before ? meet(before, flow) : flow);
}

/**
 * The games from `from`, `depth` moves in, by the goal they first get to
 * (`goalOf` a move that counts, none for any other), where the punishing side
 * plays its best move for one each time: the first listed of equals. Others
 * as good, but for rounding, only show that a single game isn't needed
 * (`Flow.once`), so they get there with a share of 0. `movesAt` gives a
 * position's moves, and `worth` is the chances' (`steeredChances`), which counts
 * the same moves.
 */
export function flowsInto<M extends Move, Goal extends NonNullable<unknown>>(
  from: PositionKey,
  depth: number,
  movesAt: (key: PositionKey) => readonly M[],
  worth: SteeredChances<M>['worth'],
  goalOf: (move: M) => Goal | undefined,
): ReadonlyMap<Goal, Flow> {
  const met = new Map<Goal, Flow>();
  let games = new Map([[from, ALL_GAMES]]);
  for (let ply = depth; games.size; ply++) {
    const next = new Map<PositionKey, Flow>();
    for (const [at, flow] of games) {
      const here = movesAt(at);
      const playable = here.filter((move) => move.share && worth(move, ply));
      const best = Math.max(...playable.map((move) => worth(move, ply)));
      const choices = playable.filter((move) => move.chosen && worth(move, ply) > best - ROUNDING);
      const taken = choices.find((move) => worth(move, ply) === best);
      for (const move of taken ? choices : playable) {
        const played = taken && move !== taken ? { ...flow, share: 0 } : flow;
        const goal = goalOf(move);
        if (goal === undefined) join(next, move.to, through(move, played));
        else join(met, goal, through(move, played));
      }
    }
    games = next;
  }
  return met;
}
