import { type FinalAnalysis, forSide, type Evaluation } from '@/evaluation/evaluation';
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
  const moves = analysis.lines.filter((line) => line.uci);
  if (!moves.length) throw new Error('Patricia found no move');
  const best = pawnsFor(moves[0].evaluation, side);
  const most = allowance(rating);
  // The best always qualifies, also when it mates (where the loss would be NaN).
  const loses = (evaluation: Evaluation) => best - pawnsFor(evaluation, side);
  return moves.findLast(({ evaluation }, rank) => !rank || loses(evaluation) <= most)!.uci!;
}

/** `side`'s advantage in pawns, endless when it mates or is mated. */
const pawnsFor = ({ mate, score, pawns }: Evaluation, side: Color) =>
  forSide(mate === undefined ? pawns : score > 0.5 ? Infinity : -Infinity, side);
