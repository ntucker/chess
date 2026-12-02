import { describe, expect, it } from '@jest/globals';

import { type MarkedPositions, positionHash } from '@/progress/progress';

import type { Lesson, LessonMove, Mistake, PositionKey } from './lesson';
import { keyAfter, readShippedLesson, SAMPLE, uci, uciLine } from './lesson.fixture';
import { opportunityMarks } from './marks';
import { guideCues, lessonOpportunities } from './opportunities';

/** A move after `sans`, written in SAN, played in `games` games of the one band. */
const move = (sans: string[], san: string, games: number, extra: Partial<LessonMove> = {}) => ({
  uci: uci(...sans, san),
  games: [games],
  ...extra,
});
const mistake = (fields: Mistake) => ({ mistake: fields });

/**
 * A small Black repertoire, one band of counts. After 1.e4 e5, 40 of 100
 * games play the marked 2.Qh5 (gain 0.5); after 2.Nf3 Nc6, 10 of 100 play
 * the marked 3.Nxe5 (gain 0.2), so 0.3 × 0.1 × 0.2 ranks under 0.5 × 0.4 × 0.5.
 * The book's 2...Nc6 answers 2.Qh5 and ends a line.
 * After 1.d4 d5, the marked 2.c4 has no gain yet: a trap from a guide.
 */
const at = (...sans: string[]) => keyAfter(...sans);
const positions: Record<PositionKey, { moves: LessonMove[]; games: number[] }> = {
  [at()]: { moves: [move([], 'e4', 100), move([], 'd4', 100)], games: [200] },
  [at('e4')]: { moves: [move(['e4'], 'e5', 100, { book: true })], games: [100] },
  [at('e4', 'e5')]: {
    moves: [
      move(['e4', 'e5'], 'Nf3', 60),
      move(['e4', 'e5'], 'Qh5', 40, mistake({ gain: [0.5], cost: 0.3 })),
    ],
    games: [100],
  },
  [at('e4', 'e5', 'Qh5')]: {
    moves: [move(['e4', 'e5', 'Qh5'], 'Nc6', 30, { book: true })],
    games: [40],
  },
  [at('e4', 'e5', 'Qh5', 'Nc6')]: { moves: [], games: [30] },
  [at('e4', 'e5', 'Nf3')]: {
    moves: [move(['e4', 'e5', 'Nf3'], 'Nc6', 60, { book: true })],
    games: [60],
  },
  [at('e4', 'e5', 'Nf3', 'Nc6')]: {
    moves: [
      move(['e4', 'e5', 'Nf3', 'Nc6'], 'Bc4', 90),
      move(['e4', 'e5', 'Nf3', 'Nc6'], 'Nxe5', 10, mistake({ gain: [0.2], cost: 0.25 })),
    ],
    games: [100],
  },
  [at('d4')]: { moves: [move(['d4'], 'd5', 100, { book: true })], games: [100] },
  [at('d4', 'd5')]: {
    moves: [move(['d4', 'd5'], 'c4', 50, mistake({ verdict: 'losesMaterial' }))],
    games: [100],
  },
};
const variation = SAMPLE.positions[at()].variation;
const LESSON: Lesson = {
  ...SAMPLE,
  side: 'black',
  popularity: { ratingBands: [1400], speeds: [], date: '2026-11-25' },
  positions: Object.fromEntries(
    Object.entries(positions).map(([key, entry]) => [key, { variation, ...entry }]),
  ),
};

describe('lessonOpportunities', () => {
  const list = lessonOpportunities(LESSON, 0, []);

  it('ranks by reach × share × gain, the unscored after', () => {
    expect(list.map(({ san }) => san)).toEqual(['Qh5', 'Nxe5', 'c4']);
    const [qh5, nxe5, c4] = list;
    expect(qh5).toMatchObject({ reach: 0.5, share: 0.4, score: 0.5 * 0.4 * 0.5 });
    expect(nxe5.reach).toBeCloseTo(0.5 * 0.6);
    expect(nxe5.score).toBeCloseTo(0.3 * 0.1 * 0.2);
    expect(c4.score).toBeUndefined();
  });

  it('gives each the line into it from the start, then the mistake, and its cue', () => {
    const [qh5, nxe5] = list;
    expect(qh5.line).toEqual(uciLine('e4', 'e5', 'Qh5'));
    expect(nxe5.line).toEqual(uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Nxe5'));
    expect(qh5.next).toBe(at('e4', 'e5', 'Qh5'));
  });

  it("counts reach from the board's position, leaving out the mistakes it can't reach", () => {
    const from = (...sans: string[]) =>
      lessonOpportunities(LESSON, 0, uciLine(...sans)).map(({ san, reach, line }) => ({
        san,
        reach,
        line,
      }));
    // Nearer a mistake, more of the games from here reach it.
    expect(from('e4', 'e5')).toEqual([
      { san: 'Qh5', reach: 1, line: uciLine('e4', 'e5', 'Qh5') },
      { san: 'Nxe5', reach: expect.closeTo(0.6), line: uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Nxe5') },
    ]);
    // Past 2.Qh5, and away from 1.d4.
    expect(from('e4', 'e5', 'Nf3').map(({ san }) => san)).toEqual(['Nxe5']);
    expect(from('d4').map(({ san }) => san)).toEqual(['c4']);
    // The same line twice is the same list, worked out once.
    const twice = uciLine('e4', 'e5');
    expect(lessonOpportunities(LESSON, 0, twice)).toBe(lessonOpportunities(LESSON, 0, [...twice]));
    // Off the guide, or past every mistake.
    expect(from('e4', 'c5')).toEqual([]);
    expect(from('e4', 'e5', 'Qh5')).toEqual([]);
  });

  it("lists the cues of the lesson's opportunities from its start, wherever the board is", () => {
    const cues = list.map(({ next }) => next);
    lessonOpportunities(LESSON, 0, uciLine('e4', 'e5', 'Qh5'));
    expect([...guideCues(LESSON)]).toEqual(expect.arrayContaining(cues));
    expect(guideCues(LESSON).size).toBe(cues.length);
  });

  it('keeps the lists of the 16 positions last asked for', () => {
    const lesson: Lesson = { ...LESSON };
    const ask = (...sans: string[]) => lessonOpportunities(lesson, 0, uciLine(...sans));
    const first = ask();
    const others = ['a3', 'a4', 'b3', 'b4', 'c3', 'c4', 'd3', 'e3', 'f3', 'f4', 'g3', 'g4'];
    for (const san of others) ask(san);
    // Asked for again, the start is the newest kept.
    expect(ask()).toBe(first);
    for (const san of ['h3', 'h4', 'Na3', 'Nh3']) ask(san);
    expect(ask()).toBe(first);
    // Sixteen new positions since (each with 1...e5 after it): the start is worked out again.
    for (const san of [...others, 'h3', 'h4', 'Na3', 'Nh3']) ask(san, 'e5');
    expect(ask()).not.toBe(first);
  });

  it('leaves the reach, shares and scores out without a band', () => {
    const unbanded = lessonOpportunities(LESSON, undefined, []);
    expect(unbanded).toHaveLength(3);
    expect(
      unbanded.every(
        ({ reach, share, score }) =>
          reach === undefined && share === undefined && score === undefined,
      ),
    ).toBe(true);
  });

  it("lists none of the learner's own mistakes", () => {
    expect(lessonOpportunities(LESSON, 0, [])).not.toEqual([]);
    expect(lessonOpportunities({ ...LESSON, side: 'white' }, 0, [])).toEqual([]);
  });

  it("leaves out a mistake only a learner's move off the book leads to", () => {
    // 1...c5 isn't the book's move, so the guide never plays into 2.Qh5 there.
    const offBook: Lesson = {
      ...LESSON,
      positions: {
        [at()]: { variation, moves: [move([], 'e4', 100)], games: [100] },
        [at('e4')]: {
          variation,
          moves: [move(['e4'], 'e5', 90, { book: true }), move(['e4'], 'c5', 10)],
          games: [100],
        },
        [at('e4', 'c5')]: {
          variation,
          moves: [move(['e4', 'c5'], 'Qh5', 10, mistake({ gain: [0.5], cost: 0.3 }))],
          games: [10],
        },
      },
    };
    expect(lessonOpportunities(offBook, 0, [])).toEqual([]);
  });

  it("lists a mistake on the lesson's first move, at its start", () => {
    const first: Lesson = {
      ...LESSON,
      positions: {
        [at()]: {
          variation,
          moves: [move([], 'e4', 90), move([], 'f3', 10, mistake({ gain: [0.1], cost: 0.2 }))],
          games: [100],
        },
        [at('f3')]: { variation, moves: [move(['f3'], 'e5', 10, { book: true })], games: [10] },
      },
    };
    expect(lessonOpportunities(first, 0, []).map(({ line }) => line)).toEqual([[uci('f3')]]);
  });

  it('shares the games equally among the moves where the band counts none', () => {
    // Nothing counted at the start: 1.e4, the guide's only move there, takes every game.
    const uncounted: Lesson = {
      ...LESSON,
      positions: { ...LESSON.positions, [at()]: { variation, moves: [{ uci: uci('e4') }] } },
    };
    const [qh5] = lessonOpportunities(uncounted, 0, []);
    expect(qh5).toMatchObject({ san: 'Qh5', reach: 1 });
  });

  it("ranks the Stafford lesson's top three for 1400 players by worth, not reach alone", () => {
    const stafford = lessonOpportunities(readShippedLesson('stafford'), 2, []);
    expect(stafford.every(({ score }) => score !== undefined)).toBe(true);
    const after = (...sans: string[]) =>
      uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', ...sans);
    const top = stafford.slice(0, 3);
    expect(top.map(({ line }) => line)).toEqual([
      after('Nc3', 'Bc5', 'Bc4'),
      after('d3', 'Bc5', 'Bg5'),
      after('Nc3', 'Bc5', 'd3'),
    ]);
    // By what knowing each is worth, not by reach alone: 6.Bg5 comes more often.
    expect(top[1].reach).toBeGreaterThan(top[0].reach ?? 1);
    expect(top.map(({ mates }) => mates)).toEqual([true, true, false]);
    // The guide's punishing reply: 6.Bc4? Ng4 and 6.Bg5? Nxe4.
    expect(top.slice(0, 2).map(({ reply }) => reply)).toEqual(['f6g4', 'f6e4']);
  });
});

describe('opportunityMarks', () => {
  const marked = (passed: PositionKey[], seen: PositionKey[] = []): MarkedPositions => ({
    seen: seen.map(positionHash),
    passed: passed.map(positionHash),
  });
  const list = lessonOpportunities(LESSON, 0, []);

  it('marks a mistake seen once its cue was shown, passed once every line end below it is', () => {
    const marks = (progress: MarkedPositions) =>
      opportunityMarks(LESSON, progress, list).filter(Boolean);
    expect(marks(marked([]))).toEqual([]);
    expect(marks(marked([], [at('e4', 'e5', 'Qh5')]))).toEqual(['seen']);
    expect(marks(marked([at('e4', 'e5', 'Qh5', 'Nc6')]))).toEqual(['passed']);
  });
});
