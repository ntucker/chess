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
 * choices). Counts come last (`withGames`), asked top down, so a band no game
 * of reaches a position isn't asked there.
 */
import type { SetupMove, SetupNode, Uci } from '@/lesson/lesson';
import { moveGames } from '@/lesson/share';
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

/** What a band reached no game of reads: no games, so none of its moves either. */
const UNREACHED: Replies = { shares: {}, thin: true, games: 0 };

/**
 * `lines` (from the set-up `at`) with each of `bands` bands' games on the
 * erring side's positions and moves, the most played over every band first;
 * undefined while an answer is missing. `replies(node, band)` is that band's
 * answer at an erring position, undefined until it has one (the caller asks
 * for it then). A band isn't asked where no game of it reaches the position:
 * a move of the erring side's before it was played 0 times there. It counts 0,
 * as `addPopularity` (./popularity.ts) counts a guide position no game reaches.
 */
export function withGames(
  lines: SetupNode,
  at: Node,
  bands: number,
  replies: (node: Node, band: number) => Replies | undefined,
): SetupNode | undefined {
  let missing = false;
  const visit = (node: SetupNode, here: Node, erring: boolean, reached: boolean[]): SetupNode => {
    const next = (move: SetupMove, after: boolean[]): SetupMove =>
      move.then
        ? { ...move, then: visit(move.then, legalChild(here, move.uci, 0), !erring, after) }
        : move;
    if (!erring) return { ...node, moves: node.moves.map((move) => next(move, reached)) };
    const answers = reached.map((yes, band) => (yes ? replies(here, band) : UNREACHED));
    if (answers.some((answer) => !answer)) {
      missing = true;
      return node;
    }
    const counted = node.moves.map((move) => {
      const games = answers.map((answer) => played(answer!, move.uci));
      return { ...next(move, games.map(Boolean)), games };
    });
    return {
      ...node,
      moves: counted.sort((a, b) => moveGames(b, 'all')! - moveGames(a, 'all')!),
      games: answers.map((answer) => answer!.games ?? 0),
    };
  };
  const counted = visit(
    lines,
    at,
    true,
    Array.from({ length: bands }, () => true),
  );
  return missing ? undefined : counted;
}
/** The games that played `uci` in a band's `replies`: its share of the games reaching the position. */
const played = ({ shares, games }: Replies, uci: Uci) =>
  Math.round((shares[uci] ?? 0) * (games ?? 0));
