/**
 * A set-up's lines as the lesson stores them (`SetupMeasure.lines`, piece 5
 * of docs/plans/opportunity-guide.md): each rating band's walk from the
 * set-up (`Setup.lines`) merged into one tree, with each band's games on the
 * erring side's positions and moves.
 *
 * At the erring side's turn the tree holds every reply some band's walk
 * played that some band's games play, and the set-up's best defence
 * (`withGames`). At the punishing side's it holds one move: the choice of the
 * band nearest `FIND_BAND` (that band first) whose walk reached the position
 * and didn't stop open there, and only the bands that chose the same move go on below it, so
 * a line never mixes two choices. A band that chose another move there loses
 * the replies only it walked below (`MergedLines.differing` counts those
 * choices). Counts come last (`withGames`), asked top down, so a band no game
 * of reaches a position isn't asked there.
 */
import { type Analysis, isFinal, scoreFor } from '@/evaluation/evaluation';
import { thousandths } from '@/lesson/finds';
import { isBestDefence, type SetupMove, type SetupNode, type Uci } from '@/lesson/lesson';
import { isMetReply } from '@/lesson/select';
import { mostPlayedFirst, thinBy } from '@/lesson/share';
import type { OurTurn, TheirTurn } from '@/opportunity/setups';
import {
  legalChild,
  type Node,
  type Replies,
  resultAt,
  type SourceReplies,
} from '@/opportunity/walk';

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
    // A band whose line stopped open made no choice: the next band that plays on chooses.
    const [, chosen] =
      bands.find(([, turn]) => !('end' in turn) || turn.end.kind !== 'open') ?? bands[0];
    const after: (TheirTurn | undefined)[] = [];
    for (const [band, turn] of bands) {
      if (turn.uci === chosen.uci) {
        if (!('end' in turn)) after[band] = turn.then;
      } else if (turn.uci) differing++;
    }
    if ('end' in chosen) {
      const { kind } = chosen.end;
      // Checkmate and a game over the board tells; an open line just stops.
      if (kind !== 'mate' && kind !== 'won') return undefined;
      return { moves: chosen.uci ? [{ uci: chosen.uci }] : [], end: kind };
    }
    const then = theirs(after);
    return { moves: [{ uci: chosen.uci, ...(then && { then }) }] };
  };

  const lines = theirs(walks);
  return { lines, differing };
}

/**
 * `lines` with White's best-play score after the set-up's best defence, the
 * first move of `analysis` (the set-up's full search). The walk plays the
 * erring side's best by its sketch, and only where the replies over the
 * share floor leave games for it, so where no band's walk played the full
 * search's best, it joins the lines with nothing after it.
 */
export function withBestDefence(lines: SetupNode, analysis: Analysis | undefined): SetupNode {
  if (!isFinal(analysis)) throw new Error('A kept set-up has its full search');
  const [{ uci, evaluation }] = analysis.lines;
  if (!uci) throw new Error("The set-up's full search names no move");
  const bestPlay = scoreFor(evaluation, 'white');
  const moves: readonly SetupMove[] = lines.moves.some((move) => move.uci === uci)
    ? lines.moves
    : [...lines.moves, { uci }];
  return {
    ...lines,
    moves: moves.map((move) =>
      move.uci === uci ? { ...move, then: { moves: [], ...move.then, bestPlay } } : move,
    ),
  };
}

/**
 * `lines` (from the set-up `at`) with our answer after each of the erring
 * side's mistakes whose line stopped open there: `answer(node)`, the reply
 * that punishes it (`punishingReply`), so every mistake the tree flags shows
 * how to punish it.
 */
export function withAnswers(lines: SetupNode, at: Node, answer: (node: Node) => Uci): SetupNode {
  const visit = (node: SetupNode, here: Node, erring: boolean): SetupNode => ({
    ...node,
    moves: node.moves.map((move) => {
      const after = legalChild(here, move.uci, 0);
      if (move.then) return { ...move, then: visit(move.then, after, !erring) };
      if (!erring || move.cost === undefined || resultAt(after)) return move;
      return { ...move, then: { moves: [{ uci: answer(after) }] } };
    }),
  });
  return visit(lines, at, true);
}

/** What a band reads where too few of its games reach a position to count them: no games, so none of its moves either. */
const UNREACHED: SourceReplies = { shares: {}, thin: true, games: 0 };

/**
 * `lines` (from the set-up `at`) with each of `bands` bands' games on the
 * erring side's positions and moves, the most played over every band first,
 * and Maia's estimate of each move (`SetupMove.estimate`) where too few of
 * some band's games reach the position; undefined while an answer is missing.
 * `answers.replies(node, band)` is that band's counts at an erring position,
 * `answers.estimate(node, band)` Maia's, each undefined until it has one (the
 * caller asks for it then). A band isn't asked for counts where fewer than
 * `MIN_GAMES` of its games reach the position (`thinBy`): a move of the
 * erring side's before it was played that few times there. It counts 0 below
 * that move, as `addPopularity` (./popularity.ts) counts a guide position no
 * game reaches, so Maia's estimate stands in for it too.
 *
 * It keeps only what a learner meets:
 * - The erring side's moves some band plays enough at a position enough of
 *   its games reach (`isMetReply`), and the
 *   set-up's best defence (`isBestDefence`). Where the games run out, the
 *   walk plays Stockfish's moves to finish the line.
 * - A line ends with the punishing move before an erring position that keeps
 *   no move, or that the line has already passed through (a repetition).
 * - Where every reply the erring side keeps ends at once in a concrete win
 *   and none is a mistake, the punishing move before them ends the line with
 *   `end: 'won'`.
 */
export function withGames(
  lines: SetupNode,
  at: Node,
  bands: number,
  answers: {
    readonly replies: (node: Node, band: number) => SourceReplies | undefined;
    readonly estimate: (node: Node, band: number) => Replies | undefined;
  },
): SetupNode | undefined {
  let missing = false;
  const visit = (
    node: SetupNode,
    here: Node,
    erring: boolean,
    reached: boolean[],
    passed: ReadonlySet<string>,
  ): SetupNode => {
    const next = (move: SetupMove, after: boolean[]): SetupMove => {
      if (!move.then) return move;
      const child = legalChild(here, move.uci, 0);
      if (!erring && passed.has(child.key)) return { uci: move.uci };
      return {
        ...move,
        then: visit(move.then, child, !erring, after, new Set([...passed, here.key])),
      };
    };
    if (!erring) {
      const [move] = node.moves;
      if (!move) return node;
      const ours = next(move, reached);
      const kept = ours.then?.moves ?? [];
      if (!kept.length) return { ...node, moves: [{ uci: ours.uci }] };
      // Nothing more to learn once the win is in, unless a reply there is another mistake.
      if (kept.every((reply) => reply.then?.end === 'won' && reply.cost === undefined))
        return { ...node, moves: [{ uci: ours.uci }], end: 'won' };
      return { ...node, moves: [ours] };
    }
    const asked = reached.map((yes, band) => (yes ? answers.replies(here, band) : UNREACHED));
    // Maia's are asked beside the counts, as soon as one band's are thin.
    const thin = asked.some((answer) => answer?.thin);
    const bandReplies = every(asked);
    const estimates = thin ? every(reached.map((_, band) => answers.estimate(here, band))) : [];
    if (!bandReplies || !estimates) {
      missing = true;
      return node;
    }
    const games = bandReplies.map((answer) => answer.games ?? 0);
    const counted = node.moves.flatMap((move) => {
      const plays = bandReplies.map((answer) => played(answer, move.uci));
      const stored: SetupMove = {
        ...move,
        games: plays,
        ...(thin && {
          estimate: estimates.map(({ shares }) => thousandths(shares[move.uci] ?? 0)),
        }),
      };
      if (!isMetReply({ games }, stored) && !isBestDefence(move)) return [];
      return [
        next(
          stored,
          plays.map((games) => !thinBy(games)),
        ),
      ];
    });
    return { ...node, moves: counted.sort(mostPlayedFirst), games };
  };
  const counted = visit(
    lines,
    at,
    true,
    Array.from({ length: bands }, () => true),
    new Set(),
  );
  return missing ? undefined : counted;
}

/** `answers`, or undefined while any is missing. */
const every = <T>(answers: readonly (T | undefined)[]) =>
  answers.every((answer): answer is T => answer !== undefined) ? answers : undefined;

/** The games that played `uci` in a band's `replies`: its share of the games reaching the position. */
const played = ({ shares, games }: Replies, uci: Uci) =>
  Math.round((shares[uci] ?? 0) * (games ?? 0));
