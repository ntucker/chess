/**
 * The punishing side's candidates on the way to a set-up: the moves the
 * set-up walk tries at each of its positions, each with what it gives away.
 */
import { parseUci } from 'chessops/util';

import { INACCURACY_LOSS, listedLoss, type MoveLoss, moveLoss } from '@/analysis/quality';
import {
  type Analysis,
  type AnalysisLine,
  finalOnly,
  scoreFor,
  sketchOnly,
} from '@/evaluation/evaluation';
import type { Uci } from '@/lesson/lesson';
import { isSacrifice } from '@/review/exchange';
import { SACRIFICES_DEPTH } from '@/stockfish/sacrifices';

import type { SetupContext } from './setupSearches';
import { legalChild, type Node } from './walk';

/** A move of the punishing side's, with what it gives away beside the best. */
export interface Candidate {
  readonly uci: Uci;
  readonly cost: number;
}

/**
 * The candidates at `node`, once it is sketched: of Stockfish's top
 * `ourMoves`, the best and those worth trying (`worthTrying`), and of the
 * best sacrifices (`bestSacrifices`), those worth trying.
 */
export const ourCandidates = (node: Node, context: SetupContext): Candidate[] =>
  candidatesAmong(node, [], context);

/**
 * The candidates at `board`, where the finder opens: `ourCandidates`, and the
 * other moves named there (`otherMoves`) that are worth trying.
 */
export function boardCandidates(board: Node, context: SetupContext): Candidate[] {
  // Asked first, so Patricia searches beside Stockfish.
  const others = otherMoves(board, context);
  return candidatesAmong(board, others, context);
}

/** The candidates at `node`, once it is sketched: among Stockfish's top moves, the best sacrifices there and `others`. */
function candidatesAmong(node: Node, others: readonly Uci[], context: SetupContext): Candidate[] {
  const analysis = context.sketch(node);
  if (!analysis) return [];
  const tried = new Set([...others, ...bestSacrifices(node, context)]);
  return [
    ...topCandidates(node, analysis, context),
    ...otherCandidates(node, analysis, [...tried], context),
  ];
}

function topCandidates(node: Node, analysis: Analysis, context: SetupContext): Candidate[] {
  return topMoves(analysis, context).flatMap((uci, rank) =>
    uci ? asCandidate(node, uci, listedLoss(analysis, uci, context.side), context, rank === 0) : [],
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
  return [...new Set([...movesOf(wide?.lines), ...patriciaMoves(board, context)])];
}

/**
 * Patricia's top `patriciaMoves` at the board, once its search is final.
 * Asked for beside Stockfish's search there, since it runs on its own engine.
 */
function patriciaMoves(board: Node, { answers, limits, ask }: SetupContext): Uci[] {
  if (!limits.patriciaMoves || !answers.patricia) return [];
  const found = finalOnly(answers.patricia(board, limits.patriciaMoves));
  if (!found) ask('patricia', board, limits.patriciaMoves);
  return movesOf(found?.lines);
}

/**
 * The best `sacrifices` of the piece sacrifices at `node`, by a search of
 * them alone, that keep the score at `gambitFloor` there. That search is
 * short, so it only names them (`otherCandidates` judges each); the floor
 * saves a sketch after each of the many that just lose the piece.
 */
function bestSacrifices(node: Node, { answers, limits, side, ask }: SetupContext): Uci[] {
  if (!limits.sacrifices || !answers.sacrifices) return [];
  const found = sketchOnly(answers.sacrifices(node, limits.sacrifices), SACRIFICES_DEPTH);
  if (!found) ask('sacrifices', node, limits.sacrifices);
  return movesOf(
    found?.lines.filter(({ evaluation }) => scoreFor(evaluation, side) >= limits.gambitFloor),
  );
}

/**
 * Of `moves`, those not in Stockfish's top `ourMoves` at `node`, each a
 * candidate where it is worth trying (`worthTrying`): judged by `analysis`
 * where it lists the move, else by a sketch after it.
 */
function otherCandidates(
  node: Node,
  analysis: Analysis,
  moves: readonly Uci[],
  context: SetupContext,
): Candidate[] {
  const top = topMoves(analysis, context);
  const judged = (uci: Uci) => {
    const listed = listedLoss(analysis, uci, context.side);
    if (listed) return listed;
    const after = context.sketch(legalChild(node, uci, 0));
    return after && moveLoss(analysis, after, uci, context.side);
  };
  return moves
    .filter((uci) => !top.includes(uci))
    .flatMap((uci) => asCandidate(node, uci, judged(uci), context));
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
 * (it gives up a piece, `isSacrifice`) that keeps the score at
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
    isSacrifice(node.pos, move)
  );
}

/** Stockfish's top `ourMoves` in `analysis`, best first; none for a line that names no move. */
const topMoves = (analysis: Analysis, { limits }: SetupContext) =>
  analysis.lines.slice(0, limits.ourMoves).map(({ uci }) => uci);

/** The moves `lines` name, in their order. */
const movesOf = (lines: readonly AnalysisLine[] = []): Uci[] =>
  lines.flatMap(({ uci }) => uci ?? []);
