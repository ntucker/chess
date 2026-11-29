import { describe, expect, it } from '@jest/globals';

import { type Analysis, type Evaluation, SKETCH_DEPTH } from '@/evaluation/evaluation';
import { parsePosition, playLine, sanToUci } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import { MIN_GAMES } from './limits';
import { findSetups } from './setups';
import { type Answers, type MoveCounts, repliesFrom, type Request, type Spot } from './walk';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function at(sans: string): { line: Uci[]; key: string } {
  const pos = parsePosition(START)!;
  const line = sans
    .split(' ')
    .filter(Boolean)
    .map((san) => {
      const move = sanToUci(pos, san)!;
      Array.from(playLine([move], pos));
      return move;
    });
  return { line, key: [...playLine([], pos)][0].key };
}

/** White's expected score, or `#-3` when Black mates in 3. */
const evaluation = (score: number | string): Evaluation =>
  typeof score === 'number'
    ? { score, pawns: 0 }
    : { score: 0, pawns: 0, mate: Number(score.slice(1)) };

const counts = new Map<string, MoveCounts>();
const searches = new Map<string, Analysis>();
function games(sans: string, played: Record<string, number>) {
  const pos = parsePosition(START)!;
  for (const move of at(sans).line) Array.from(playLine([move], pos));
  counts.set(
    at(sans).key,
    Object.fromEntries(Object.entries(played).map(([san, n]) => [sanToUci(pos, san)!, n])),
  );
}
function lines(sans: string, ranked: [san: string | undefined, score: number | string][]) {
  const pos = parsePosition(START)!;
  for (const move of at(sans).line) Array.from(playLine([move], pos));
  searches.set(at(sans).key, {
    lines: ranked.map(([san, score]) => ({
      ...(san && { uci: sanToUci(pos, san)! }),
      evaluation: evaluation(score),
    })),
    depth: SKETCH_DEPTH,
    final: true,
  });
}

// The Stafford after 4...dxc6, for Black: 5.d3 (60%) and Black's 5...Bc5
// enter a position where 30% of White players play 6.Bg5, which walks into
// mate. 5...Be7 is a worse move Black may also play (still 40% against best
// defence); 5...h6 falls under the gambit floor. Positions not listed have
// no games and a search that names no move.
const OPENING = 'e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6';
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
const known: Answers = {
  replies: ({ key }: Spot) => repliesFrom(key, counts.get(key) ?? {}, MIN_GAMES),
  analysis: ({ key }: Spot) => searches.get(key) ?? NO_MOVE,
};
const run = (answers: Answers) =>
  findSetups({ start: START, line: at(OPENING).line, side: 'black', answers });

describe('findSetups', () => {
  it('scores a set-up by reach × payoff, from the higher of the board and the move before', () => {
    const { setups, board, requests } = run(known);
    expect(requests).toEqual([]);
    expect(board).toBeCloseTo(0.4);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup.line).toEqual(at(`${OPENING} d3 Bc5`).line.slice(-2));
    expect(setup.mistakes).toEqual([
      { uci: at(`${OPENING} d3 Bc5 Bg5`).line.at(-1), share: 0.3, cost: 0.55 },
    ]);
    // 30% of lines mate (1), 70% stay open at the 45% before 5...Bc5, over that 45%.
    expect(setup.reach).toBeCloseTo(0.6);
    expect(setup.payoff).toBeCloseTo(0.3 + 0.7 * 0.45 - 0.45);
    expect(setup.trapped).toBeCloseTo(0.3);
    expect(setup.trapped * setup.gain).toBeCloseTo(setup.payoff);
    expect(setup.score).toBeCloseTo(0.6 * setup.payoff);
  });

  it('asks for what it lacks and settles on the same set-ups', () => {
    const asked = new Set<string>();
    const has = (kind: Request['kind'], { key }: Spot) => asked.has(`${kind} ${key}`);
    const answers: Answers = {
      replies: (spot) => (has('replies', spot) ? known.replies(spot) : undefined),
      analysis: (spot) =>
        has('full', spot) || has('sketch', spot) ? known.analysis(spot) : undefined,
    };
    let result = run(answers);
    for (let round = 0; result.requests.length && round < 50; round++) {
      for (const { kind, spot } of result.requests) asked.add(`${kind} ${spot.key}`);
      result = run(answers);
    }
    expect(result.requests).toEqual([]);
    expect(result.setups).toEqual(run(known).setups);
  });
});
