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
import { type CountedShare, personCount } from './share';

/** A guide move a game may play, the learner's (`chosen`) or the opponent's. */
export interface OddsMove extends Move, Pick<CountedShare, 'ofGames'> {
  readonly uci: Uci;
  /** The name of the trap the opponent falls into by playing it: only on a marked mistake. */
  readonly trap?: string;
}

/** How often something happens. */
interface Chance {
  readonly chance: number;
  /** It rests on a move the person played against played in one game, who may not repeat it. */
  readonly once?: true;
}

/** How often the opponent falls into any of `traps`, each game counted at the first. */
export interface Trapped extends Chance {
  /** Each, likeliest first, whose chances add up to `chance`. */
  readonly traps: readonly TrapChance[];
}

export interface TrapChance extends Chance {
  readonly name: string;
}

/** What follows a move at the board, the learner playing best for a trap. */
export interface TrapOdds extends Trapped {
  /** The learner's next move, as text names it ("...Bc5"), where all of `traps` follow from that one. */
  readonly next?: string;
  /** What it splits into, where the learner has more to choose from than `next`; else none. */
  readonly branches: readonly TrapBranch[];
  /** How many more replies trap somebody, too few to be a branch (`LEAST_SHARE`): 0 without branches. */
  readonly more: number;
}

/** The learner's options at their next turn, or the traps sprung before it: a single option that names no move. */
export interface TrapBranch {
  /** The opponent's reply that leads to the turn, as text names it, and its share of the games: none where the board's move does. */
  readonly reply?: CountedShare & { readonly move: string; readonly share: number };
  /** Counted from the turn, most often trapping first. */
  readonly options: readonly TrapOption[];
}

/** One of the learner's moves, as text names it, and what follows it. */
export interface TrapOption extends Trapped {
  readonly move?: string;
}

/**
 * The least chance that lists a reply or an option of the learner's on its
 * own: a reply's of all games after the board's move, an option's of those
 * that get to its turn.
 */
const LEAST_SHARE = 0.01;

/** Games on their way through the guide. */
interface Flow {
  readonly share: number;
  /** The moves one person played once that all of them go through: without that game, none would. */
  readonly once: readonly OddsMove[];
}

const ALL_GAMES: Flow = { share: 1, once: [] };

/** The part of `flow` that plays `move`. */
const through = (flow: Flow, move: OddsMove): Flow => ({
  share: flow.share * move.share,
  once: personCount(move)?.games === 1 ? [...flow.once, move] : flow.once,
});

/** A turn where the learner picks their next move, and how often games get there. */
interface Turn {
  readonly at: PositionKey;
  readonly ply: number;
  readonly share: number;
  /** The opponent's reply that leads there, where the board's move doesn't. */
  readonly reply?: OddsMove;
}

/**
 * What follows each of `start`'s moves that lead to a trap, by move, where
 * games play `moves` for up to `plies` moves. The move's own share is left
 * out, since this is what happens once it is played. Only the learner's next
 * move splits it: a choice further on is left to best play, as the board
 * shows it once there. Traps of one name, which several move orders can
 * reach, count as one. A move after which no counted game falls into a trap
 * has none.
 */
export function trapOdds(
  start: PositionKey,
  moves: readonly OddsMove[],
  plies: number,
): ReadonlyMap<Uci, TrapOdds> {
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

  /** What games at `from`, `depth` moves in, fall into, the learner playing best. */
  const trappedFrom = (from: PositionKey, depth: number): Trapped => {
    const trapped = new Map<string, Flow>();
    let games = new Map([[from, ALL_GAMES]]);
    for (let ply = depth; games.size; ply++) {
      const next = new Map<PositionKey, Flow>();
      for (const [at, flow] of games) {
        const here = movesAt(at);
        for (const move of isLearners(here) ? choicesAt({ at, ply }).slice(0, 1) : here) {
          if (!move.share) continue;
          if (move.trap !== undefined) add(trapped, move.trap, through(flow, move));
          else if (worth(move, ply) > 0) add(next, move.to, through(flow, move));
        }
      }
      games = next;
    }
    return addedUp(trapped);
  };

  const optionsAt = (turn: Turn): TrapOption[] =>
    choicesAt(turn)
      .filter((move, i) => i === 0 || worth(move, turn.ply) >= LEAST_SHARE)
      .map(({ uci, to }) => ({ move: named(turn.at, uci), ...trappedFrom(to, turn.ply + 1) }));

  const oddsAfter = (to: PositionKey): TrapOdds => {
    const trapping = ({ at, ply, share }: Turn) => share * chanceAt(at, ply);
    const turns = nextTurns(movesAt(to), to)
      .filter((turn) => trapping(turn) > 0)
      .sort((a, b) => trapping(b) - trapping(a));
    // Traps sprung before the learner's next move are no choice's.
    const sprung = new Map<string, Flow>();
    for (const move of movesAt(to))
      if (move.trap !== undefined && move.share > 0)
        add(sprung, move.trap, through(ALL_GAMES, move));
    const now: readonly TrapBranch[] = sprung.size ? [{ options: [addedUp(sprung)] }] : [];
    const [next, ...others] = new Set(turns.map((turn) => named(turn.at, choicesAt(turn)[0].uci)));
    const oneNext = !now.length && !others.length;
    const often = turns.filter((turn) => trapping(turn) >= LEAST_SHARE);
    // Where no reply traps often, all are told, or none beside a trap sprung now: one list says it all.
    const told = often.length || now.length ? often : turns;
    const later = told.map((turn) => ({
      reply: turn.reply && {
        move: named(to, turn.reply.uci),
        share: turn.share,
        ofGames: turn.reply.ofGames,
      },
      options: optionsAt(turn),
    }));
    const chooses = later.some(({ options }) => options.length > 1);
    const splits = later.length > 0 && (!oneNext || chooses);
    return {
      ...trappedFrom(to, 1),
      next: oneNext ? next : undefined,
      branches: splits ? [...now, ...later] : [],
      more: splits ? turns.length - told.length : 0,
    };
  };

  return new Map(
    movesAt(start)
      .filter(({ trap, to }) => trap === undefined && chanceAt(to, 1) > 0)
      .map(({ uci, to }) => [uci, oddsAfter(to)]),
  );
}

/** The learner's next turns once the game is at `to`, whose moves are `moves`: that one, or one per reply. */
function nextTurns(moves: readonly OddsMove[], to: PositionKey): Turn[] {
  if (isLearners(moves)) return [{ at: to, ply: 1, share: 1 }];
  return moves
    .filter(({ trap }) => trap === undefined)
    .map((reply) => ({ at: reply.to, ply: 2, share: reply.share, reply }));
}

/** `trapped`, the games that fall into each trap by name, some into one, as a whole. */
function addedUp(trapped: ReadonlyMap<string, Flow>): Trapped {
  const falling = [...trapped]
    .filter(([, { share }]) => share > 0)
    .sort(([, a], [, b]) => b.share - a.share);
  return {
    ...chanceOf(falling.map(([, flow]) => flow).reduce(plus)),
    traps: falling.map(([name, flow]) => ({ name, ...chanceOf(flow) })),
  };
}

const chanceOf = ({ share, once }: Flow): Chance => ({
  chance: share,
  ...(once.length > 0 && { once: true }),
});

/** Whether `moves`, all those of one position, are the learner's: one side moves there. */
const isLearners = (moves: readonly OddsMove[]) => moves[0]?.chosen ?? false;

/** `uci`, played at `at`, as text names it: "...Bc5". */
const named = (at: PositionKey, uci: Uci) => unnumberedMove(sanAt(at, uci), keyTurn(at));

const plus = (a: Flow, b: Flow): Flow => ({
  share: a.share + b.share,
  once: a.once.filter((move) => b.once.includes(move)),
});

const add = <K>(map: Map<K, Flow>, key: K, flow: Flow) => {
  const before = map.get(key);
  map.set(key, before ? plus(before, flow) : flow);
};
