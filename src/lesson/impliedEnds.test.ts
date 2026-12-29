import { describe, expect, it } from '@jest/globals';

import { linePlace } from './cleanRun';
import { impliedEnds, walkImpliedEnds } from './impliedEnds';
import type { Lesson, PositionKey, VariationId } from './lesson';
import { guideMoves, readShippedLesson, shippedIds, uciLine } from './lesson.fixture';
import { earnedMarks } from './marks';
import { lineVariationId } from './select';
import { lessonView } from './view';

/** `impliedEnds` the slow way: every guide move from every entry, with no walk. */
function everyEnd(lesson: Lesson): Map<PositionKey, VariationId[]> {
  const ends = new Map<PositionKey, VariationId[]>();
  for (const { entry, next } of guideMoves(lesson)) {
    if (next in lesson.positions) continue;
    const reached = ends.get(next) ?? [];
    if (!reached.includes(entry.variation)) reached.push(entry.variation);
    ends.set(next, reached);
  }
  return ends;
}

/** `ends` with each end's variations in one order, to compare. */
const sorted = (ends: ReadonlyMap<PositionKey, readonly VariationId[]>) =>
  new Map([...ends].map(([key, variations]) => [key, [...variations].sort()]));

describe('impliedEnds', () => {
  it.each(shippedIds)(
    '%s: each position a guide move leads to that the file lacks, with the variations it is played in',
    (id) => {
      const lesson = readShippedLesson(id);
      expect(sorted(impliedEnds(lesson))).toEqual(sorted(everyEnd(lesson)));
    },
  );

  it.each(shippedIds)(
    "%s: a guide move never leads beyond the guide, and keeps the variation it's played in",
    (id) => {
      const lesson = readShippedLesson(id);
      for (const { key, entry, next } of guideMoves(lesson)) {
        expect(linePlace(lesson, next)).not.toBe('beyond');
        if (!(next in lesson.positions))
          expect(lineVariationId(lesson, [key, next])).toBe(entry.variation);
      }
    },
  );
});

describe('a line end reached another way', () => {
  // 1.d4 d5 2.c4 c6 3.cxd5 cxd5 4.Nf3 Nf6 5.Nc3 g6: the guide plays 5...Nc6 or 5...Bf5 here, and
  // reaches the position after 5...g6 by another order, where its line ends.
  const slav = readShippedLesson('slav');
  const line = uciLine('d4', 'd5', 'c4', 'c6', 'cxd5', 'cxd5', 'Nf3', 'Nf6', 'Nc3', 'g6');
  const view = lessonView({ lesson: slav, line, ply: line.length, opponent: 1500 });

  it("is the end of the guide's line, not beyond it", () => {
    expect(view.key in slav.positions).toBe(false);
    expect(slav.positions[view.keys.at(-2)!].moves.map(({ uci }) => uci)).not.toContain('g7g6');
    expect(view.place).toBe('end');
    expect(view.lineEnd).toBe(line.length);
  });

  it('stays in the variation the line was in, which the guide reaches it from inside', () => {
    expect(view.variation.map(({ id }) => id)).toEqual(['slav', 'exchange-variation']);
  });

  it('earns its seen mark in Explore', () => {
    expect(earnedMarks('slav', view, { mode: 'explore' }, [])).toEqual([
      { lesson: 'slav', key: view.key, mark: 'seen' },
    ]);
  });
});

describe('walkImpliedEnds', () => {
  /** A copy of the largest lesson, so no other test has walked it. */
  const unwalked = (): Lesson => ({ ...readShippedLesson('caro-kann') });
  /** A `more` that says yes `n` times: 1,000 positions, of the Caro-Kann's 17,618. */
  const times = (n: number) => () => n-- > 0;

  it('walks the guide a slice at a time, to the same ends', () => {
    const lesson = unwalked();
    let slices = 1;
    while (walkImpliedEnds(lesson, times(1000))) slices++;
    expect(slices).toBeGreaterThan(1);
    expect(walkImpliedEnds(lesson, times(1000))).toBe(false);
    expect(sorted(impliedEnds(lesson))).toEqual(sorted(everyEnd(lesson)));
  });

  it('finishes the walk at once when read part way through', () => {
    const lesson = unwalked();
    expect(walkImpliedEnds(lesson, times(1000))).toBe(true);
    expect(sorted(impliedEnds(lesson))).toEqual(sorted(everyEnd(lesson)));
    expect(walkImpliedEnds(lesson, times(1000))).toBe(false);
  });
});
