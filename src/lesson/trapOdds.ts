/**
 * How often the opponent falls into one of the lesson's traps once a move at
 * the board is played, and how that splits by the learner's next move, for
 * the candidate list. Only the opponent's moves carry chances; the learner is
 * taken to play whichever of the guide's moves traps most often. Traps that
 * follow from the same moves of the learner's add up, since the opponent's
 * replies decide which one happens; traps that need different ones never do.
 * A line that comes back to a position it went through counts no further
 * (`gamesFrom`), so a check the learner can repeat traps no more than once.
 */
import { keyTurn, sanAt, unnumberedMove } from '@/game/replay';
import { type Flow, flowsInto, join, meet, through } from '@/opportunity/flows';
import { gamesFrom, type Move, type Place, steeredChances } from '@/opportunity/walk';

import type { PositionKey, Uci } from './lesson';
import type { CountedShare } from './share';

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

/** A turn where the learner picks their next move, and how often games get there. */
interface Turn {
  readonly place: Place<OddsMove>;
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
  const places = gamesFrom(start, moves, plies);
  const { chanceAt, worth } = steeredChances(places, ({ trap }) => trap !== undefined);
  /** The learner's moves on the way to a trap, best first; ties keep the guide's order. */
  const choicesAt = ({ steps }: Place<OddsMove>) =>
    steps.filter((step) => worth(step) > 0).sort((a, b) => worth(b) - worth(a));

  /** What games at `place` fall into, the learner playing best. */
  const trappedFrom = (place: Place<OddsMove>): Trapped =>
    addedUp(flowsInto(place, worth, ({ trap }) => trap));

  const optionsAt = (place: Place<OddsMove>): TrapOption[] =>
    choicesAt(place)
      .filter((step, i) => i === 0 || worth(step) >= LEAST_SHARE)
      .map(({ move, to }) => ({ move: named(place.at, move.uci), ...trappedFrom(to) }));

  const oddsAfter = (after: Place<OddsMove>): TrapOdds => {
    const trapping = ({ place, share }: Turn) => share * chanceAt(place);
    const turns = nextTurns(after)
      .filter((turn) => trapping(turn) > 0)
      .sort((a, b) => trapping(b) - trapping(a));
    // Traps sprung before the learner's next move are no choice's.
    const sprung = new Map<string, Flow>();
    for (const { move } of after.steps)
      if (move.trap !== undefined && move.share > 0) join(sprung, move.trap, through(move));
    const now: readonly TrapBranch[] = sprung.size ? [{ options: [addedUp(sprung)] }] : [];
    const [next, ...others] = new Set(
      turns.map(({ place }) => named(place.at, choicesAt(place)[0].move.uci)),
    );
    const oneNext = !now.length && !others.length;
    const often = turns.filter((turn) => trapping(turn) >= LEAST_SHARE);
    // Where no reply traps often, all are told, or none beside a trap sprung now: one list says it all.
    const told = often.length || now.length ? often : turns;
    const later = told.map((turn) => ({
      reply: turn.reply && {
        move: named(after.at, turn.reply.uci),
        share: turn.share,
        ofGames: turn.reply.ofGames,
      },
      options: optionsAt(turn.place),
    }));
    const chooses = later.some(({ options }) => options.length > 1);
    const splits = later.length > 0 && (!oneNext || chooses);
    return {
      ...trappedFrom(after),
      next: oneNext ? next : undefined,
      branches: splits ? [...now, ...later] : [],
      more: splits ? turns.length - told.length : 0,
    };
  };

  return new Map(
    places[0].steps
      .filter(({ move, to }) => move.trap === undefined && chanceAt(to) > 0)
      .map(({ move, to }) => [move.uci, oddsAfter(to)]),
  );
}

/** The learner's next turns once the game is at `place`: that one, or one per reply. */
function nextTurns(place: Place<OddsMove>): Turn[] {
  if (isLearners(place)) return [{ place, share: 1 }];
  return place.steps
    .filter(({ move }) => move.trap === undefined)
    .map(({ move, to }) => ({ place: to, share: move.share, reply: move }));
}

/** `trapped`, the games that fall into each trap by name, some into one, as a whole. */
function addedUp(trapped: ReadonlyMap<string, Flow>): Trapped {
  const falling = [...trapped]
    .filter(([, { share }]) => share > 0)
    .sort(([, a], [, b]) => b.share - a.share);
  return {
    // With what the learner's equally good moves lead to, of no share.
    ...chanceOf([...trapped.values()].reduce(meet)),
    traps: falling.map(([name, flow]) => ({ name, ...chanceOf(flow) })),
  };
}

const chanceOf = ({ share, once }: Flow): Chance => ({
  chance: share,
  ...(once.length > 0 && { once: true }),
});

/** Whether the learner moves at `place`: one side plays all its moves. */
const isLearners = ({ steps }: Place<OddsMove>) => steps[0]?.move.chosen ?? false;

/** `uci`, played at `at`, as text names it: "...Bc5". */
const named = (at: PositionKey, uci: Uci) => unnumberedMove(sanAt(at, uci), keyTurn(at));
