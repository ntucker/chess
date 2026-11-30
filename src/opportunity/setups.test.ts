import { describe, expect, it } from '@jest/globals';

import { type Analysis, SKETCH_DEPTH } from '@/evaluation/evaluation';
import { sanToUci } from '@/game/replay';

import { MIN_GAMES } from './limits';
import { at, evaluation, type Lines, search, START } from './opportunity.fixture';
import { estimateSetups, findSetups, setupPayoff, type SetupResult, setupTrapped } from './setups';
import { type Answers, type MoveCounts, repliesFrom, type Request, type Spot } from './walk';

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

/** `walk` called again, answering what it asks for from `known`, until it asks for nothing (or 50 rounds). */
function settle(walk: (answers: Answers) => SetupResult): SetupResult {
  const asked = new Set<string>();
  const has = (kind: Request['kind'], { key }: Spot) => asked.has(`${kind} ${key}`);
  const answers: Answers = {
    replies: (spot) => (has('replies', spot) ? known.replies(spot) : undefined),
    analysis: (spot) =>
      has('full', spot) || has('sketch', spot) ? known.analysis(spot) : undefined,
  };
  let result = walk(answers);
  for (let round = 0; result.requests.length && round < 50; round++) {
    for (const { kind, spot } of result.requests) asked.add(`${kind} ${spot.key}`);
    result = walk(answers);
  }
  return result;
}

describe('setupPayoff and setupTrapped', () => {
  const ends = { won: 0.4, score: 0.9, cost: 0.02 };

  it('pays a gambit back before it counts: open lines at the set-up less our later costs, over the before score', () => {
    expect(setupPayoff(ends, { setup: 0.35, before: 0.5, board: 0.5 })).toBeCloseTo(0.058);
    expect(setupTrapped(ends, 0.5)).toBe(0.4);
  });

  it('counts from the board where it stands higher than before the entering move', () => {
    expect(setupPayoff(ends, { setup: 0.35, before: 0.5, board: 0.55 })).toBeCloseTo(0.008);
    // Concrete lines that don't clear the baseline trap nothing.
    expect(setupTrapped(ends, 0.95)).toBe(0);
  });
});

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
    // 30% of lines mate (1), 70% stay open at the set-up's 45%, over the 45% before 5...Bc5.
    expect(setup.reach).toBeCloseTo(0.6);
    expect(setup.ends).toEqual({ won: 0.3, score: 1, cost: 0 });
    expect(setup.payoff).toBeCloseTo(0.3 + 0.7 * 0.45 - 0.45);
    expect(setup.trapped).toBeCloseTo(0.3);
    expect(setup.trapped * setup.gain).toBeCloseTo(setup.payoff);
    expect(setup.score).toBeCloseTo(0.6 * setup.payoff);
  });

  it('asks for what it lacks and settles on the same set-ups', () => {
    const result = settle(run);
    expect(result.requests).toEqual([]);
    expect(result.setups).toEqual(run(known).setups);
  });
});

describe('estimateSetups', () => {
  it('scores a set-up by what its likely mistakes give away, from sketches alone', () => {
    const { setups, board, requests } = estimateSetups({
      start: START,
      line: at(OPENING).line,
      side: 'black',
      answers: known,
    });
    expect(requests).toEqual([]);
    expect(board).toBeCloseTo(0.4);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup.line).toEqual(at(`${OPENING} d3 Bc5`).line.slice(-2));
    // 6.Bg5 (30%) gives away 0.55 from the 45% before 5...Bc5, the higher baseline.
    expect(setup.payoff).toBeCloseTo(0.3 * 0.55);
    expect(setup.trapped).toBeCloseTo(0.3);
    expect(setup.score).toBeCloseTo(0.6 * 0.3 * 0.55);
  });

  it("asks for the board's sketch first, which every payoff counts from", () => {
    // White to move at the board: the walk itself sketches only Black's positions.
    const { requests } = estimateSetups({
      start: START,
      line: at(OPENING).line,
      side: 'black',
      answers: { replies: known.replies, analysis: () => undefined },
    });
    expect(requests[0]).toEqual({
      kind: 'sketch',
      spot: { line: at(OPENING).line, key: at(OPENING).key },
    });
  });

  it('stops at its sketch budget, asking for nothing past it, and says it was cut short', () => {
    const input = { start: START, line: at(OPENING).line, side: 'black' as const, answers: known };
    expect(estimateSetups(input).cut).toBe(false);
    // The board's sketch is the whole budget: no set-up position is sketched.
    const cut = estimateSetups({ ...input, limits: { sketches: 1 } });
    expect(cut).toMatchObject({ cut: true, setups: [] });
    expect(cut.board).toBeCloseTo(0.4);
    const none = estimateSetups({
      ...input,
      answers: { replies: known.replies, analysis: () => undefined },
      limits: { sketches: 1 },
    });
    expect(none.requests.filter(({ kind }) => kind === 'sketch')).toHaveLength(1);
  });

  it('asks for nothing past the sketch where it was cut short', () => {
    const walk = (answers: Answers, sketches?: number) =>
      estimateSetups({
        start: START,
        line: at(OPENING).line,
        side: 'black',
        answers,
        limits: { sketches },
      });
    for (const sketches of [1, 2, 3, 4, 5, 6, 8]) {
      settle((answers) => {
        const result = walk(answers, sketches);
        // Up to the cut it asks what the whole walk asks, in the same order, and nothing after it.
        const whole = walk(answers).requests.slice(0, result.requests.length);
        expect({ sketches, requests: result.requests }).toEqual({ sketches, requests: whole });
        return result;
      });
    }
  });
});
