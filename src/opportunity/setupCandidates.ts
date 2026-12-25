/**
 * The punishing side's candidates on the way to a set-up: the moves the
 * set-up walk tries at each of its positions, each with what it gives away.
 */
import { parseUci } from 'chessops/util';

import { INACCURACY_LOSS, type MoveLoss, moveLoss } from '@/analysis/quality';
import { type Analysis, finalOnly, scoreFor } from '@/evaluation/evaluation';
import type { Uci } from '@/lesson/lesson';
import { materialGivenUp } from '@/review/exchange';

import type { SetupContext } from './setupSearches';
import { legalChild, type Node } from './walk';

/** A move of the punishing side's, with what it gives away beside the best. */
export interface Candidate {
  readonly uci: Uci;
  readonly cost: number;
}

/**
 * The candidates at `node`, once it is sketched: of Stockfish's top
 * `ourMoves`, the best and those worth trying (`worthTrying`).
 */
export function ourCandidates(node: Node, context: SetupContext): Candidate[] {
  const analysis = context.sketch(node);
  return analysis ? topCandidates(node, analysis, context) : [];
}

/**
 * The candidates at `board`, where the finder opens: `ourCandidates`, and the
 * other moves named there (`otherMoves`) that are worth trying.
 */
export function boardCandidates(board: Node, context: SetupContext): Candidate[] {
  // Asked first, so Patricia searches beside Stockfish.
  const others = otherMoves(board, context);
  const analysis = context.sketch(board);
  return analysis
    ? [
        ...topCandidates(board, analysis, context),
        ...otherCandidates(board, analysis, others, context),
      ]
    : [];
}

function topCandidates(node: Node, analysis: Analysis, context: SetupContext): Candidate[] {
  return topMoves(analysis, context).flatMap((uci, rank) =>
    uci ? asCandidate(node, uci, listedLoss(analysis, uci, context), context, rank === 0) : [],
  );
}

/**
 * The moves to try at the board besides Stockfish's top `ourMoves`: its top
 * `boardMoves`, from a search ranking that many, and Patricia's
 * (`patriciaMoves`). The wider search only names them: each is judged against
 * the board's own sketch (`otherCandidates`), since ranking more moves to the
 * same depth moves the best one's evaluation, and with it every loss (from
 * the Italian board, 4.c3 0.23 pawns with 3 lines, 0.43 with 5).
 */
function otherMoves(board: Node, context: SetupContext): Uci[] {
  const { ourMoves, boardMoves } = context.limits;
  const wide = boardMoves > ourMoves ? context.sketch(board, boardMoves) : undefined;
  return [...new Set([...movesOf(wide), ...patriciaMoves(board, context)])];
}

/**
 * Patricia's top `patriciaMoves` at the board, once its search is final.
 * Asked for beside Stockfish's search there, since it runs on its own engine.
 */
function patriciaMoves(board: Node, { answers, limits, ask }: SetupContext): Uci[] {
  if (!limits.patriciaMoves || !answers.patricia) return [];
  const found = finalOnly(answers.patricia(board, limits.patriciaMoves));
  if (!found) ask('patricia', board, limits.patriciaMoves);
  return movesOf(found);
}

/**
 * Of `moves`, those not in Stockfish's top `ourMoves` at `board`, each a
 * candidate where it is worth trying (`worthTrying`): judged by `analysis`
 * where it lists the move, else by a sketch after it.
 */
function otherCandidates(
  board: Node,
  analysis: Analysis,
  moves: readonly Uci[],
  context: SetupContext,
): Candidate[] {
  const listed = movesOf(analysis);
  const top = topMoves(analysis, context);
  const judged = (uci: Uci) => {
    if (listed.includes(uci)) return listedLoss(analysis, uci, context);
    const after = context.sketch(legalChild(board, uci, 0));
    return after && moveLoss(analysis, after, uci, context.side);
  };
  return moves
    .filter((uci) => !top.includes(uci))
    .flatMap((uci) => asCandidate(board, uci, judged(uci), context));
}

/** `uci` as a candidate where it is judged (`judged`) and is the best (`best`) or worth trying. */
const asCandidate = (
  node: Node,
  uci: Uci,
  judged: MoveLoss | undefined,
  context: SetupContext,
  best = false,
): Candidate[] =>
  judged && (best || worthTrying(node, uci, judged, context)) ? [{ uci, cost: judged.loss }] : [];

/**
 * Whether the punishing side's `uci` at `node` is worth trying, by what it
 * gives away beside the best (`loss`) and the evaluation that judges it: a
 * good move (under the inaccuracy limit, `INACCURACY_LOSS`), or a sacrifice
 * (it gives up a piece, `materialGivenUp`) that keeps the score at
 * `gambitFloor` or more. A worse move that sacrifices nothing sets no trap
 * worth its cost.
 */
function worthTrying(
  node: Node,
  uci: Uci,
  { loss, evaluation }: MoveLoss,
  { side, limits }: SetupContext,
) {
  if (loss < INACCURACY_LOSS) return true;
  const move = parseUci(uci);
  return (
    scoreFor(evaluation, side) >= limits.gambitFloor &&
    !!move &&
    'from' in move &&
    materialGivenUp(node.pos, move) > 0
  );
}

/** What `uci`, a move `analysis` lists, gives away beside its best. */
const listedLoss = (analysis: Analysis, uci: Uci, { side }: SetupContext) =>
  moveLoss(analysis, undefined, uci, side);

/** Stockfish's top `ourMoves` in `analysis`, best first; none for a line that names no move. */
const topMoves = (analysis: Analysis, { limits }: SetupContext) =>
  analysis.lines.slice(0, limits.ourMoves).map(({ uci }) => uci);

/** The moves `analysis` lists, best first. */
const movesOf = (analysis: Analysis | undefined): Uci[] =>
  (analysis?.lines ?? []).flatMap(({ uci }) => uci ?? []);
