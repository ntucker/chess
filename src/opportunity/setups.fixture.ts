/**
 * Answers for the set-up tests: the Stafford after 4...dxc6, where Black's
 * 5...Bc5 sets up 6.Bg5?, which walks into mate.
 */
import { type Analysis, SKETCH_DEPTH } from '@/evaluation/evaluation';
import { sanToUci } from '@/game/replay';

import { MIN_GAMES } from './limits';
import { at, evaluation, type Lines, search } from './opportunity.fixture';
import { type Answers, type MoveCounts, repliesFrom, type Spot } from './walk';

const counts = new Map<string, MoveCounts>();
const searches = new Map<string, Analysis>();
function games(sans: string, played: Record<string, number>) {
  const { pos, key } = at(sans);
  counts.set(
    key,
    Object.fromEntries(Object.entries(played).map(([san, n]) => [sanToUci(pos, san)!, n])),
  );
}
const lines = (sans: string, ranked: Lines) =>
  searches.set(at(sans).key, search(sans, ranked, true));

// The Stafford after 4...dxc6, for Black: 5.d3 (60%) and Black's 5...Bc5
// enter a position where 30% of White players play 6.Bg5, which walks into
// mate. 5...Be7 is a worse move Black may also play (still 40% against best
// defence); 5...h6 falls under the gambit floor. Positions not listed have
// no games and a search that names no move.
export const OPENING = 'e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6';
games(OPENING, { d3: 600, Nc3: 400 });
lines(OPENING, [['d3', 0.6]]);
lines(`${OPENING} d3`, [
  ['Bc5', 0.55],
  ['Be7', 0.6],
  ['h6', 0.75],
]);
games(`${OPENING} d3 Bc5`, { Be2: 700, Bg5: 300 });
lines(`${OPENING} d3 Bc5`, [['Be2', 0.55]]);
lines(`${OPENING} d3 Bc5 Bg5`, [['Nxe4', '#-3']]);
games(`${OPENING} d3 Be7`, { Be2: 1000 });
lines(`${OPENING} d3 Be7`, [['Be2', 0.6]]);

const NO_MOVE: Analysis = {
  lines: [{ evaluation: evaluation(0.5) }],
  depth: SKETCH_DEPTH,
  final: true,
};
export const known: Answers = {
  replies: ({ key }: Spot) => repliesFrom(key, counts.get(key) ?? {}, MIN_GAMES),
  analysis: ({ key }: Spot) => searches.get(key) ?? NO_MOVE,
};
