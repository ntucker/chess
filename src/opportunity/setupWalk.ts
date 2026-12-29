/**
 * The walk that finds set-up candidates: it plays the punishing side's
 * candidates and the erring side's likely replies on from the board, and
 * keeps each position a candidate enters. It asks for the searches that tell
 * the mistakes there as it goes, so they queue in walk order, and leaves
 * whether one is a set-up, and what it is worth, for the finder to judge.
 */
import type { PositionKey, Uci } from '@/lesson/lesson';

import { boardCandidates, ourCandidates } from './setupCandidates';
import type { MistakesAt } from './setupMistakes';
import type { SetupSearches } from './setupSearches';
import { type Node, Walk } from './walk';

/** A position a move of the punishing side's enters. */
export interface Entry<W = WayIn> {
  readonly to: Node;
  /** The most games any way in plays into `to` (`Walk.gamesAt`). */
  readonly games: number | undefined;
  /**
   * The most reached way into `to`. Finding it reads the whole walk, so ask
   * only once a likely reply at `to` is a mistake: at most positions none is.
   */
  readonly wayIn: () => W;
}

/** One way into an entered position. */
export interface WayIn {
  /** The position before the entering move. */
  readonly from: Node;
  /** The moves from the board on, ending with the entering move. */
  readonly line: readonly Uci[];
  /** What the entering move gives away beside the best, by the search that listed it. */
  readonly cost: number;
  /** The chance the erring side's moves lead from the board to `from`. */
  readonly reach: number;
  /** `reach` rests on one game of the person the walk counts (`reachOf`). */
  readonly reachOnce: boolean;
}

/** A punishing move into a position: where it's played from and to, and what it gives away beside the best. */
interface Way {
  readonly from: Node;
  readonly to: Node;
  readonly uci: Uci;
  readonly cost: number;
}

/**
 * Walks from where `line` leads from `start` until its frontier or the budget
 * runs out, the highest `priority` first (`Walk`'s own unless given), and
 * returns the positions entered, in the order the walk first entered them.
 * Each one's mistakes are asked for (`mistakesAt`) as it comes off the
 * frontier, so a set-up's searches come in the walk's order.
 */
export function walkSetups(
  { start, line }: { readonly start: string; readonly line: readonly Uci[] },
  searches: SetupSearches,
  mistakesAt: MistakesAt,
  priority?: (node: Node) => number,
): Entry[] {
  const { context } = searches;
  const walk = new Walk(start, line, context, priority);
  const entered = new Map<PositionKey, Ways>();
  for (const node of walk) {
    if (searches.cut) break;
    if (node.pos.turn === context.side) {
      const board = node === walk.opening;
      const candidates = (board ? boardCandidates : ourCandidates)(node, context);
      if (board) searches.growFor(candidates.filter(({ pastSacrifice }) => !pastSacrifice).length);
      for (const { uci, cost, pastSacrifice } of candidates) {
        enter(entered, { from: node, to: walk.play(node, uci, false, pastSacrifice), uci, cost });
      }
      continue;
    }
    const replies = walk.replies(node);
    if (entered.has(node.key)) mistakesAt(node, walk.gamesAt(node.key));
    for (const reply of replies ?? []) walk.follow(node, reply);
  }
  return entriesOf(walk, entered);
}

/** The ways into one position, by where each is played from, in the order those were first recorded. */
type Ways = Map<PositionKey, Way>;

/** Records `way`: played again from a position walked again after a lift, it takes the old one's place. */
function enter(entered: Map<PositionKey, Ways>, way: Way) {
  const ways = entered.get(way.to.key) ?? new Map();
  entered.set(way.to.key, ways.set(way.from.key, way));
}

/** Each position of `entered` the walk still holds: a lift may have forgotten some ways in, or all (`Walk.holds`). */
function entriesOf(walk: Walk, entered: ReadonlyMap<PositionKey, Ways>): Entry[] {
  const all = walk.reachOf();
  // Read off the guide (`onGuide` false), so whether a move is `guided` doesn't count.
  const reach = ({ from }: Way) => all.reach(from.key, false);
  return [...entered.values()].flatMap((ways) => {
    const held = [...ways.values()].filter(({ to }) => walk.holds(to));
    if (!held.length) return [];
    // The node is the first held way's.
    const [{ to }] = held;
    const wayIn = () => {
      const way = held.reduce((most, other) => (reach(other) > reach(most) ? other : most));
      const line = [...way.from.line.slice(walk.opening.line.length), way.uci];
      const reachOnce = all.once(way.from.key, false);
      return { from: way.from, line, cost: way.cost, reach: reach(way), reachOnce };
    };
    return [{ to, games: walk.gamesAt(to.key), wayIn }];
  });
}
