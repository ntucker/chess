/**
 * The walk that finds set-up candidates: it plays the punishing side's
 * candidates and the erring side's likely replies on from the board, and
 * keeps each position a candidate enters. Whether one is a set-up, and what
 * it is worth, is for the finder to judge.
 */
import type { PositionKey, Uci } from '@/lesson/lesson';

import { boardCandidates, ourCandidates } from './setupCandidates';
import type { MistakesAt } from './setupMistakes';
import type { SetupSearches } from './setupSearches';
import type { Node, Walk } from './walk';

/** A position a move of the punishing side's enters, by its most reached way in. */
export interface Entry {
  /** The position before the entering move, and the one it enters. */
  readonly from: Node;
  readonly to: Node;
  /** The moves from the board to `to`, ending with the entering move. */
  readonly line: readonly Uci[];
  /** What the entering move gives away beside the best, by the search that listed it. */
  readonly cost: number;
  /** The chance the erring side's moves lead from the board to `from`. */
  readonly reach: number;
  /** The most games any way in plays into `to` (`Walk.gamesAt`). */
  readonly games: number | undefined;
}

/** A punishing move into a position: where it's played from and to, and what it gives away beside the best. */
interface Way {
  readonly from: Node;
  readonly to: Node;
  readonly uci: Uci;
  readonly cost: number;
}

/**
 * Walks from `walk`'s opening until its frontier or the budget runs out, and
 * returns the positions entered, in the order the walk first entered them.
 * Each one's mistakes are asked for (`mistakesAt`) as it comes off the
 * frontier, so a set-up's searches come in the walk's order.
 */
export function walkSetups(walk: Walk, searches: SetupSearches, mistakesAt: MistakesAt): Entry[] {
  const { context } = searches;
  const entered = new Map<PositionKey, Way[]>();
  for (const node of walk) {
    if (searches.cut) break;
    if (node.pos.turn === context.side) {
      const board = node === walk.opening;
      const candidates = (board ? boardCandidates : ourCandidates)(node, context);
      if (board) searches.growFor(candidates.length);
      for (const { uci, cost } of candidates) {
        enter(entered, { from: node, to: walk.play(node, uci, false), uci, cost });
      }
      continue;
    }
    const replies = walk.replies(node);
    if (entered.has(node.key)) mistakesAt(node, walk.gamesAt(node.key));
    for (const reply of replies ?? []) walk.follow(node, reply);
  }
  return entriesOf(walk, entered);
}

/** Records `way` in. Played again from a position walked again after a lift, the new way replaces the old. */
function enter(entered: Map<PositionKey, Way[]>, way: Way) {
  const ways = entered.get(way.to.key) ?? [];
  const again = ways.findIndex(({ from }) => from.key === way.from.key);
  if (again < 0) ways.push(way);
  else ways[again] = way;
  entered.set(way.to.key, ways);
}

/** Each position of `entered` the walk still holds: a lift may have forgotten some ways in, or all (`Walk.holds`). */
function entriesOf(walk: Walk, entered: ReadonlyMap<PositionKey, readonly Way[]>): Entry[] {
  const reachOf = walk.reachOf();
  // Read off the guide (`onGuide` false), so whether a move is `guided` doesn't count.
  const reach = ({ from }: Way) => reachOf(from.key, false);
  return [...entered.values()].flatMap((ways) => {
    const held = ways.filter(({ to }) => walk.holds(to));
    if (!held.length) return [];
    // The node is the first held way's: ways stay in the order their from-positions were first recorded.
    const [{ to }] = held;
    const way = held.reduce((most, other) => (reach(other) > reach(most) ? other : most));
    const line = [...way.from.line.slice(walk.opening.line.length), way.uci];
    const { from, cost } = way;
    return [{ from, to, line, cost, reach: reach(way), games: walk.gamesAt(to.key) }];
  });
}
