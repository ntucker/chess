/**
 * A set-up's lines as the lesson stores them (`SetupMeasure.lines`, piece 5
 * of docs/plans/opportunity-guide.md): each rating band's walk from the
 * set-up (`Setup.lines`) merged into one tree, with each band's games on the
 * erring side's positions and moves.
 *
 * At the erring side's turn the tree holds every reply some band's walk
 * played. At the punishing side's it holds one move: the walk's choice in
 * `FIND_BAND` where that band's walk reached the position, else in the band
 * nearest it, and only the bands that chose the same move go on below it, so
 * a line never mixes two choices. A band that chose another move there loses
 * the replies only it walked below (`MergedLines.differing` counts those
 * choices).
 */
import type { PositionKey, SetupMove, SetupNode, Uci } from '@/lesson/lesson';
import type { OurTurn, TheirTurn } from '@/opportunity/setups';
import { legalChild, type Node, type Replies } from '@/opportunity/walk';

import { FIND_BAND } from './finderHost';

export interface MergedLines {
  /** The tree from the set-up, without counts (`withGames` adds them); undefined where every band's line stops there. */
  readonly lines?: SetupNode;
  /** How many times a band's walk chose another move than the tree's at a position both reached. */
  readonly differing: number;
}

/**
 * The bands' indexes in `ratings` in the order their walks' choices count:
 * `FIND_BAND` first, then the nearest to it, the lower of two as near.
 */
export const choiceOrder = (ratings: readonly number[]): number[] =>
  ratings
    .map((_, band) => band)
    .sort(
      (a, b) =>
        Math.abs(ratings[a] - FIND_BAND) - Math.abs(ratings[b] - FIND_BAND) ||
        ratings[a] - ratings[b],
    );

/**
 * The bands' walks from one set-up (`Setup.lines`, by band; undefined where
 * it is no set-up in that band) merged as the file's comment says, choosing
 * by `order` (`choiceOrder`).
 */
export function mergeLines(
  walks: readonly (TheirTurn | undefined)[],
  order: readonly number[],
): MergedLines {
  let differing = 0;
  const present = <T>(turns: readonly (T | undefined)[]) =>
    order.flatMap((band) => (turns[band] ? [[band, turns[band]] as const] : []));

  const theirs = (turns: readonly (TheirTurn | undefined)[]): SetupNode | undefined => {
    const walked = present(turns).flatMap(([band, turn]) =>
      'replies' in turn ? turn.replies.map((reply) => [band, reply] as const) : [],
    );
    if (!walked.length) return undefined;
    const ucis = [...new Set(walked.map(([, reply]) => reply.uci))];
    return {
      moves: ucis.map((uci): SetupMove => {
        const replies = walked.filter(([, reply]) => reply.uci === uci);
        const cost = replies.find(([, reply]) => reply.cost !== undefined)?.[1].cost;
        const after: (OurTurn | undefined)[] = [];
        for (const [band, reply] of replies) after[band] = reply.then;
        const then = ours(after);
        return { uci, ...(cost !== undefined && { cost }), ...(then && { then }) };
      }),
    };
  };

  const ours = (turns: readonly (OurTurn | undefined)[]): SetupNode | undefined => {
    const bands = present(turns);
    if (!bands.length) return undefined;
    const [, chosen] = bands[0];
    if ('end' in chosen) {
      const { kind } = chosen.end;
      // Checkmate and a game over the board tells; an open line just stops.
      if (kind !== 'mate' && kind !== 'won') return undefined;
      return { moves: chosen.uci ? [{ uci: chosen.uci }] : [], end: kind };
    }
    const after: (TheirTurn | undefined)[] = [];
    for (const [band, turn] of bands) {
      if (!('end' in turn) && turn.uci === chosen.uci) after[band] = turn.then;
      else differing++;
    }
    const then = theirs(after);
    return { moves: [{ uci: chosen.uci, ...(then && { then }) }] };
  };

  const lines = theirs(walks);
  return { lines, differing };
}

/** The positions of `lines` (from the set-up `at`) where the erring side moves, which need counts. */
export function erringNodes(lines: SetupNode, at: Node): Node[] {
  const found: Node[] = [];
  const visit = (node: SetupNode, here: Node, erring: boolean) => {
    if (erring) found.push(here);
    for (const { uci, then } of node.moves)
      if (then) visit(then, legalChild(here, uci, 0), !erring);
  };
  visit(lines, at, true);
  return found;
}

/**
 * `lines` (from the set-up `at`) with each band's games on the erring side's
 * positions and moves, from `replies` (each band's answer at a position, as
 * `erringNodes` lists them), the most played over every band first.
 */
export function withGames(
  lines: SetupNode,
  at: Node,
  replies: (key: PositionKey) => readonly Replies[],
): SetupNode {
  const visit = (node: SetupNode, here: Node, erring: boolean): SetupNode => {
    const next = (move: SetupMove): SetupMove =>
      move.then
        ? { ...move, then: visit(move.then, legalChild(here, move.uci, 0), !erring) }
        : move;
    if (!erring) return { ...node, moves: node.moves.map(next) };
    const bands = replies(here.key);
    const counted = node.moves.map((move) => ({
      ...next(move),
      games: bands.map((band) => played(band, move.uci)),
    }));
    const all = (move: SetupMove) => move.games!.reduce((sum, n) => sum + n, 0);
    return {
      ...node,
      moves: counted.sort((a, b) => all(b) - all(a)),
      games: bands.map(({ games }) => games ?? 0),
    };
  };
  return visit(lines, at, true);
}

/** The games that played `uci` in a band's `replies`: its share of the games reaching the position. */
const played = ({ shares, games }: Replies, uci: Uci) =>
  Math.round((shares[uci] ?? 0) * (games ?? 0));
