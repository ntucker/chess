/**
 * How often the opponent falls into one of the lesson's traps once a move at
 * the board is played, and how that splits by the learner's next move, for
 * the candidate list. Only the opponent's moves carry chances; the learner is
 * taken to play whichever of the guide's moves traps most often. Traps that
 * follow from the same moves of the learner's add up, since the opponent's
 * replies decide which one happens; traps that need different ones never do.
 */
import { keyTurn, sanAt, unnumberedMove } from '@/game/replay';
import { groupBy } from '@/group';
import { type Move, movesByPly, steeredChances } from '@/opportunity/walk';

import type { PositionKey, Uci } from './lesson';

/** A guide move a game may play, the learner's (`chosen`) or the opponent's. */
export interface OddsMove extends Move {
  readonly uci: Uci;
  /** The name of the trap the opponent falls into by playing it: only on a marked mistake. */
  readonly trap?: string;
}

/** One way for the learner to go on after a move, playing best but for the choice it names. */
export interface TrapOption {
  /** The learner's next move: none in the best play where it depends on the reply. */
  readonly choice?: LearnerChoice;
  /** How often the opponent then falls into a trap, each game counted at the first. */
  readonly chance: number;
  /** The traps they fall into, likeliest first, whose chances add up to `chance`. */
  readonly traps: readonly TrapChance[];
}

/** A next move of the learner's. */
export interface LearnerChoice {
  /** As text names it: "...Bc5". */
  readonly move: string;
  /** The reply it answers, as text names it, where the choice is there only after that one. */
  readonly after?: string;
  /** Where it is played. */
  readonly at: readonly PositionKey[];
}

export interface TrapChance {
  readonly name: string;
  readonly chance: number;
}

/** A reply fewer games than this play decides no choice of the learner's worth naming. */
const LEAST_SHARE = 0.01;

/** A turn where the learner picks their next move, and how often games get there. */
interface Turn {
  readonly at: PositionKey;
  readonly ply: number;
  readonly share: number;
  /** The opponent's reply that leads there, where the board's move doesn't. */
  readonly reply?: OddsMove;
}

/**
 * The learner's options after each of `start`'s moves that lead to a trap,
 * by move, where games play `moves` for up to `plies` moves: the best play
 * first, whose chance is the move's own, then each other choice of the
 * learner's next move, most often trapping first. A choice further on is left
 * to best play: the board shows it once there. The move's own share is left
 * out, since they say what follows once it is played. A move after which no
 * counted game falls into a trap has none.
 */
export function trapOdds(
  start: PositionKey,
  moves: readonly OddsMove[],
  plies: number,
): ReadonlyMap<Uci, readonly TrapOption[]> {
  const played = groupBy(moves, ({ from }) => from);
  const movesAt = (key: PositionKey): readonly OddsMove[] => played.get(key) ?? [];
  const { chanceAt, worth } = steeredChances(
    movesByPly(start, moves, plies),
    ({ trap }) => trap !== undefined,
  );
  /** The learner's moves on the way to a trap, best first; ties keep the guide's order. */
  const choicesAt = ({ at, ply }: Pick<Turn, 'at' | 'ply'>) =>
    movesAt(at)
      .filter((move) => worth(move, ply) > 0)
      .sort((a, b) => worth(b, ply) - worth(a, ply));

  /** The traps games at `from`, one move in, fall into, the learner playing best but for `swap`'s move at its turn. */
  const trapsFrom = (
    from: PositionKey,
    swap?: { readonly turn: Turn; readonly move: OddsMove },
  ): TrapChance[] => {
    const trapped = new Map<string, number>();
    const playedAt = (at: PositionKey, ply: number) => {
      if (!movesAt(at)[0]?.chosen) return movesAt(at);
      const swapped = swap?.turn.at === at && swap.turn.ply === ply;
      return [swapped ? swap.move : choicesAt({ at, ply })[0]];
    };
    let games = new Map([[from, 1]]);
    for (let ply = 1; games.size; ply++) {
      const next = new Map<PositionKey, number>();
      for (const [at, share] of games) {
        for (const move of playedAt(at, ply)) {
          const through = share * move.share;
          if (move.trap !== undefined) add(trapped, move.trap, through);
          else if (worth(move, ply) > 0) add(next, move.to, through);
        }
      }
      games = next;
    }
    return [...trapped]
      .map(([name, chance]) => ({ name, chance }))
      .filter(({ chance }) => chance > 0)
      .sort((a, b) => b.chance - a.chance);
  };
  const option = (choice: LearnerChoice | undefined, traps: readonly TrapChance[]) => ({
    choice,
    chance: traps.reduce((sum, trap) => sum + trap.chance, 0),
    traps,
  });

  const optionsAfter = (to: PositionKey): readonly TrapOption[] => {
    const turns = nextTurns(movesAt(to), to).filter(
      ({ at, ply, share }) => share >= LEAST_SHARE && chanceAt(at, ply) > 0,
    );
    // A trap sprung before the learner's next move is no choice's.
    const springsNow = movesAt(to).some(({ trap, share }) => trap !== undefined && share > 0);
    const best = springsNow
      ? undefined
      : sharedChoice(turns.map((turn) => ({ at: turn.at, uci: choicesAt(turn)[0].uci })));
    const others = turns
      .flatMap((turn) =>
        choicesAt(turn)
          .slice(1)
          .map((move) => {
            const { at, reply } = turn;
            const after = reply && named(to, reply.uci);
            return option(
              { move: named(at, move.uci), after, at: [at] },
              trapsFrom(to, { turn, move }),
            );
          }),
      )
      .sort((a, b) => b.chance - a.chance);
    return [option(best, trapsFrom(to)), ...others];
  };

  return new Map(
    movesAt(start)
      .filter(({ trap, to }) => trap === undefined && chanceAt(to, 1) > 0)
      .map(({ uci, to }) => [uci, optionsAfter(to)]),
  );
}

/** The learner's next turns once the game is at `to`, whose moves are `moves`: that one, or one per reply. */
function nextTurns(moves: readonly OddsMove[], to: PositionKey): Turn[] {
  if (moves[0]?.chosen) return [{ at: to, ply: 1, share: 1 }];
  return moves
    .filter(({ trap }) => trap === undefined)
    .map((reply) => ({ at: reply.to, ply: 2, share: reply.share, reply }));
}

/** The learner's one next move, where it is the same at each of `turns`. */
function sharedChoice(
  turns: readonly { readonly at: PositionKey; readonly uci: Uci }[],
): LearnerChoice | undefined {
  const [move, ...rest] = new Set(turns.map(({ at, uci }) => named(at, uci)));
  return move === undefined || rest.length ? undefined : { move, at: turns.map(({ at }) => at) };
}

/** `uci`, played at `at`, as text names it: "...Bc5". */
const named = (at: PositionKey, uci: Uci) => unnumberedMove(sanAt(at, uci), keyTurn(at));

const add = <K>(map: Map<K, number>, key: K, value: number) =>
  map.set(key, (map.get(key) ?? 0) + value);
