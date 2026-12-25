import { describe, expect, it } from '@jest/globals';

import type { Analysis } from '@/evaluation/evaluation';

import { LIMITS, type Limits } from './limits';
import { search, START } from './opportunity.fixture';
import { fullAnalysis } from './payoff';
import { SetupSearches } from './setupSearches';
import { walkTo } from './walk';

const node = (...line: string[]) => walkTo(START, line)!;
/** Black to move, then White. */
const [first, second, third] = [node('e2e4'), node('e2e4', 'e7e5'), node('d2d4')];

/** A run for Black that may sketch `sketches` positions, none searched but by `answer`. */
const searches = (limits: Partial<Limits>, answer?: Analysis) =>
  new SetupSearches({
    side: 'black',
    answers: {
      replies: () => undefined,
      estimate: () => undefined,
      analysis: () => answer,
    },
    limits: { ...LIMITS, ...limits },
  });
const asked = (run: SetupSearches) =>
  run.asked().requests.map(({ kind, spot, ranks }) => [kind, spot.key, ranks]);

describe('SetupSearches', () => {
  it('counts each position in the budget once, however many of its moves a sketch ranks', () => {
    const run = searches({ sketches: 1, ourMoves: 3 });
    run.context.sketch(first);
    run.context.sketch(first, 5);
    expect(run.cut).toBe(false);
    expect(asked(run)).toEqual([
      ['sketch', first.key, 3],
      ['sketch', first.key, 5],
    ]);
  });

  it('counts a sketch it reads like one it asks for', () => {
    const run = searches({ sketches: 1 }, search('e4', [['e5', 0.5]]));
    expect(run.context.sketch(first)).toBeDefined();
    expect(run.context.sketch(second)).toBeUndefined();
    expect(run.cut).toBe(true);
  });

  it('asks for nothing once cut, though it still reads what it has', () => {
    const run = searches({ sketches: 1 });
    run.context.sketch(first);
    const before = asked(run);
    expect(run.context.sketch(second)).toBeUndefined();
    run.context.sketch(first, 5);
    fullAnalysis(third, run.context);
    run.context.ask('replies', third);
    expect(run.cut).toBe(true);
    expect(asked(run)).toEqual(before);
  });

  it('stays cut when the budget grows', () => {
    const run = searches({ sketches: 1, ourMoves: 1 });
    run.context.sketch(first);
    run.context.sketch(second);
    run.growFor(5);
    expect(run.context.sketch(second)).toBeUndefined();
    expect(run.cut).toBe(true);
    expect(asked(run)).toHaveLength(1);
  });

  it("doesn't count full searches", () => {
    const run = searches({ sketches: 0 });
    fullAnalysis(first, run.context);
    fullAnalysis(second, run.context);
    expect(run.cut).toBe(false);
    expect(asked(run)).toHaveLength(2);
  });

  it("grows by a first move's share for each candidate past `ourMoves`, and never shrinks", () => {
    const sketchedAfter = (candidates: number) => {
      const run = searches({ sketches: 2, ourMoves: 2 });
      run.growFor(candidates);
      [first, second, third, node('c2c4')].forEach((at) => run.context.sketch(at));
      return asked(run).length;
    };
    expect([0, 1, 2, 3, 4].map(sketchedAfter)).toEqual([2, 2, 2, 3, 4]);
  });
});
