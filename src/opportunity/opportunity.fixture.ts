/**
 * Hand-made answers for the finders' tests: positions named by their moves
 * in SAN from the start, and searches of them by White's expected scores.
 */
import type { Chess } from 'chessops/chess';

import { type Analysis, type Evaluation, SKETCH_DEPTH } from '@/evaluation/evaluation';
import { parsePosition, playLine, sanToUci } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import { maiaReplies, type MoveCounts, repliesFrom } from './walk';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The position `sans` (moves in SAN, space-separated) reaches from the start, and its line. */
export function at(sans: string): { line: Uci[]; key: string; pos: Chess } {
  const pos = parsePosition(START)!;
  const line = sans
    .split(' ')
    .filter(Boolean)
    .map((san) => {
      const move = sanToUci(pos, san)!;
      Array.from(playLine([move], pos));
      return move;
    });
  return { line, key: [...playLine([], pos)][0].key, pos };
}

/** The explorer's replies at `key` where every game that reached it played one of `counts`' moves. */
export const repliesOf = (key: string, counts: MoveCounts) =>
  repliesFrom(key, { counts, total: Object.values(counts).reduce((sum, games) => sum + games, 0) });

/** Maia's estimate where a fixture gives none: no move, so nothing is walked past a thin position. */
export const emptyEstimate = () => maiaReplies({}, 1500);

/** White's expected score, or a mate: `#2` when White mates in 2, `#-2` when Black does. */
export function evaluation(score: number | string): Evaluation {
  if (typeof score === 'number') return { score, pawns: 0 };
  const mate = Number(score.slice(1));
  return { score: mate > 0 ? 1 : 0, pawns: 0, mate };
}

/** Lines of (SAN, White's expected score or a mate), best first. */
export type Lines = [san: string | undefined, score: number | string][];

/** A search of the position after `sans`: a sketch, or with `final`, a full search. */
export function search(sans: string, lines: Lines, final = false): Analysis {
  const { pos } = at(sans);
  return {
    lines: lines.map(([san, score]) => ({
      ...(san && { uci: sanToUci(pos, san)! }),
      evaluation: evaluation(score),
    })),
    depth: final ? 18 : SKETCH_DEPTH,
    final,
  };
}
