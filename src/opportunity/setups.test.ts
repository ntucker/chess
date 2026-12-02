import { describe, expect, it } from '@jest/globals';

import { at, search, START } from './opportunity.fixture';
import {
  estimateSetups,
  findSetups,
  measureSetup,
  setupPayoff,
  type SetupResult,
  setupTrapped,
  setupWorth,
} from './setups';
import { known, OPENING } from './setups.fixture';
import { type Answers, type Request, type Spot } from './walk';

const run = (answers: Answers) =>
  findSetups({ start: START, line: at(OPENING).line, side: 'black', answers });

/** `walk` called again, answering what it asks for from `from`, until it asks for nothing (or 50 rounds). */
function settle(walk: (answers: Answers) => SetupResult, from: Answers = known): SetupResult {
  const asked = new Set<string>();
  const has = (kind: Request['kind'], { key }: Spot) => asked.has(`${kind} ${key}`);
  const answers: Answers = {
    replies: (spot) => (has('replies', spot) ? from.replies(spot) : undefined),
    analysis: (spot) =>
      has('full', spot) || has('sketch', spot) ? from.analysis(spot) : undefined,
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
    expect(setupTrapped(ends, { before: 0.5, board: 0.5 })).toBe(0.4);
  });

  it('counts from the board where it stands higher than before the entering move', () => {
    expect(setupPayoff(ends, { setup: 0.35, before: 0.5, board: 0.55 })).toBeCloseTo(0.008);
    // Concrete lines that don't clear the baseline trap nothing.
    expect(setupTrapped(ends, { before: 0.5, board: 0.95 })).toBe(0);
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

describe('setupWorth', () => {
  it('keeps a set-up that traps something and pays over the floor, with its gain', () => {
    expect(setupWorth({ payoff: 0.06, trapped: 0.4 }, 0.01)).toEqual({
      payoff: 0.06,
      trapped: 0.4,
      gain: 0.06 / 0.4,
    });
    expect(setupWorth({ payoff: 0.06, trapped: 0 }, 0.01)).toBeUndefined();
    expect(setupWorth({ payoff: 0.01, trapped: 0.4 }, 0.01)).toBeUndefined();
  });
});

describe('measureSetup', () => {
  const measure = (sans: string) =>
    measureSetup({ start: START, line: at(sans).line, side: 'black', answers: known });

  it('measures the set-up a move enters, from the position before it', () => {
    const { setup, requests } = measure(`${OPENING} d3 Bc5`);
    expect(requests).toEqual([]);
    expect(setup?.ends).toEqual({ won: 0.3, score: 1, cost: 0 });
    expect(setup?.reach).toBe(1);
    expect(setup?.payoff).toBeCloseTo(0.3 + 0.7 * 0.45 - 0.45);
  });

  it('measures a move Stockfish ranks below the gambit floor, and finds none where no reply is a mistake', () => {
    // 5...Be7's one reply, 6.Be2, gives nothing away; 5...h6 enters a position no one has played.
    expect(measure(`${OPENING} d3 Be7`).setup).toBeUndefined();
    expect(measure(`${OPENING} d3 h6`)).toEqual({ setup: undefined, requests: [] });
  });

  it('asks for what it lacks and settles on the same measure', () => {
    const line = at(`${OPENING} d3 Bc5`).line;
    const walk = (answers: Answers) => {
      const { setup, requests } = measureSetup({ start: START, line, side: 'black', answers });
      return { setups: setup ? [setup] : [], requests, cut: false };
    };
    expect(settle(walk).setups[0]?.ends).toEqual({ won: 0.3, score: 1, cost: 0 });
  });

  it('asks nothing past a position too few games reach', () => {
    // No game plays 6...h6 after 6.Be2, so the walk asks for the replies after 6...h6
    // but not for those after 7.O-O Bd6, deeper down the same line.
    const line = at(`${OPENING} d3 Bc5`).line;
    const sans = ['Be2', 'h6', 'O-O', 'Bd6'];
    const lineTo = (n: number) => [`${OPENING} d3 Bc5`, ...sans.slice(0, n)].join(' ');
    const sketches = new Map(
      sans
        .slice(1)
        .map((next, n) => [at(lineTo(n + 1)).key, search(lineTo(n + 1), [[next, 0.55]], true)]),
    );
    const asked: string[] = [];
    const from: Answers = {
      replies: (spot) => {
        asked.push(spot.key);
        return known.replies(spot);
      },
      analysis: (spot) => sketches.get(spot.key) ?? known.analysis(spot),
    };
    const walk = (answers: Answers) => {
      const { setup, requests } = measureSetup({ start: START, line, side: 'black', answers });
      return { setups: setup ? [setup] : [], requests, cut: false };
    };
    expect(settle(walk, from).requests).toEqual([]);
    expect(asked).toContain(at(lineTo(2)).key);
    expect(asked).not.toContain(at(lineTo(4)).key);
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
