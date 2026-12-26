/**
 * How often the opponent falls into one of the lesson's traps once a move at
 * the board is played, and how that splits by the learner's next move, for
 * the candidate list. Only the opponent's moves carry chances; the learner is
 * taken to play whichever of the guide's moves traps most often. Traps that
 * follow from the same moves of the learner's add up, since the opponent's
 * replies decide which one happens; traps that need different ones never do.
 */
import { keyTurn, sanAt, unnumberedMove } from '@/game/replay';
import { append, type Move, movesByPly, steeredChances } from '@/opportunity/walk';

import type { PositionKey, Uci } from './lesson';

/** A guide move a game may play, the learner's (`chosen`) or the opponent's. */
export interface OddsMove extends Move {
  readonly uci: Uci;
  /** The name of the trap the opponent falls into by playing it: only on a marked mistake. */
  readonly trap?: string;
}

/** What a move at the board does for the lesson's traps. */
export interface TrapOdds {
  /** The position the move leads to. */
  readonly to: PositionKey;
  /**
   * The learner's best play first, whose chance is the move's own, then each
   * other choice of the learner's next move, most often trapping first. A
   * choice further on is left to best play: the board shows it once there.
   */
  readonly options: readonly TrapOption[];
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

/** A choice after fewer than this share of games isn't worth an option of its own. */
const LEAST_CHOICE = 0.01;

/** A turn where the learner picks their next move, and how often games get there. */
interface Turn {
  readonly at: PositionKey;
  readonly ply: number;
  readonly share: number;
  /** The opponent's reply that leads there, where the board's move doesn't. */
  readonly reply?: OddsMove;
}

/**
 * The odds after each of `start`'s moves that lead to a trap, by move, where
 * games play `moves` for up to `plies` moves. The move's own share is left
 * out: they say what follows once it is played. A move after which no
 * counted game falls into a trap has none.
 */
export function trapOdds(
  start: PositionKey,
  moves: readonly OddsMove[],
  plies: number,
): ReadonlyMap<Uci, TrapOdds> {
  const chanceAt = steeredChances(
    movesByPly(start, moves, plies),
    ({ trap }) => trap !== undefined,
  );
  const played = new Map<PositionKey, OddsMove[]>();
  for (const move of moves) append(played, move.from, move);
  const movesAt = (key: PositionKey): readonly OddsMove[] => played.get(key) ?? [];
  /** How often `move`, played after `ply` moves, traps the opponent. */
  const worth = ({ trap, to }: OddsMove, ply: number) =>
    trap === undefined ? chanceAt(to, ply + 1) : 1;
  /** The learner's moves on the way to a trap, best first; ties keep the guide's order. */
  const choicesAt = ({ at, ply }: Pick<Turn, 'at' | 'ply'>) =>
    movesAt(at)
      .filter((move) => worth(move, ply) > 0)
      .sort((a, b) => worth(b, ply) - worth(a, ply));

  /** The traps games from `from`, one move in, fall into, the learner playing best but for `instead` at `turn`. */
  const trapsFrom = (from: PositionKey, turn?: Turn, instead?: OddsMove): TrapChance[] => {
    const trapped = new Map<string, number>();
    let games = new Map([[from, 1]]);
    for (let ply = 1; games.size; ply++) {
      const next = new Map<PositionKey, number>();
      for (const [at, share] of games) {
        const swapped = at === turn?.at && ply === turn.ply && instead;
        const going = !movesAt(at)[0]?.chosen
          ? movesAt(at)
          : [swapped || choicesAt({ at, ply })[0]];
        for (const move of going) {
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

  const optionsAfter = (to: PositionKey): readonly TrapOption[] => {
    const chance = chanceAt(to, 1);
    const turns = nextTurns(movesAt(to), to).filter(({ at, ply }) => chanceAt(at, ply) > 0);
    // A trap sprung before the learner's next move is no choice's.
    const springsNow = movesAt(to).some(({ trap, share }) => trap !== undefined && share > 0);
    const best: TrapOption = {
      choice: springsNow
        ? undefined
        : sharedChoice(turns.map((turn) => ({ at: turn.at, uci: choicesAt(turn)[0].uci }))),
      chance,
      traps: trapsFrom(to),
    };
    const others = turns
      .filter(({ at, ply, share }) => share * chanceAt(at, ply) >= LEAST_CHOICE)
      .flatMap((turn): TrapOption[] => {
        const { at, ply, share, reply } = turn;
        return choicesAt(turn)
          .slice(1)
          .map((move) => ({
            choice: { move: named(at, move.uci), after: reply && named(to, reply.uci), at: [at] },
            chance: chance - share * (chanceAt(at, ply) - worth(move, ply)),
            traps: trapsFrom(to, turn, move),
          }));
      })
      .sort((a, b) => b.chance - a.chance);
    return [best, ...others];
  };

  return new Map(
    movesAt(start)
      .filter(({ trap, to }) => trap === undefined && chanceAt(to, 1) > 0)
      .map(({ uci, to }) => [uci, { to, options: optionsAfter(to) }]),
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
