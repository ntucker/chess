import {
  type AnalysisLine,
  type Evaluation,
  evaluationLeader,
  type FinalAnalysis,
  forSide,
} from '@/evaluation/evaluation';
import { type Color } from '@/game/replay';

/**
 * How many pawns a player rated `rating` gives away a move, by Patricia's
 * own formula for its skill levels (120 - rating / 25 centipawns): 0.28 at
 * 2300, 0.12 at 2700.
 */
export const allowance = (rating: number) => Math.max(0, 120 - rating / 25) / 100;

/**
 * The move Patricia plays at `rating` in the position its `analysis` (best
 * first) is of, which `side` is to move in: the lowest-ranked of its moves
 * that loses at most `allowance(rating)` pawns against its best. Its network
 * already ranks attacking, sacrificing moves high, so the moves it gives
 * away the least on are its boldest. The same analysis always gets the same
 * move, so a position always gets the same reply, as Maia's do.
 *
 * Patricia's own skill levels pick like this from a mistake allowance that
 * builds up over a game, and only under a time limit; this keeps its pick
 * but drops what makes a reply depend on the game before it or the device.
 */
export function patriciaReply(analysis: FinalAnalysis, side: Color, rating: number): string {
  const [best, ...rest] = analysis.lines.filter(hasMove);
  if (!best) throw new Error('Patricia found no move');
  const most = allowance(rating);
  const loses = ({ evaluation }: AnalysisLine) =>
    pawnsFor(best.evaluation, side) - pawnsFor(evaluation, side);
  // Without the best in `rest`: when it mates, its own loss would be NaN.
  return (rest.findLast((line) => loses(line) <= most) ?? best).uci;
}

const hasMove = (line: AnalysisLine): line is AnalysisLine & { readonly uci: string } => !!line.uci;

/** `side`'s advantage in pawns, endless when either side mates. */
function pawnsFor(evaluation: Evaluation, side: Color) {
  if (evaluation.mate === undefined) return forSide(evaluation.pawns, side);
  return evaluationLeader(evaluation) === side ? Infinity : -Infinity;
}
