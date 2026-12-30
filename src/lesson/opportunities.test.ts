import { describe, expect, it } from '@jest/globals';
import { parseUci } from 'chessops/util';

import { positionKey, readPositionKey } from '@/game/replay';
import { type MarkedPositions, positionHash } from '@/progress/progress';

import type { Lesson, LessonMove, Mistake, PositionKey, Uci } from './lesson';
import { keyAfter, readShippedLesson, SAMPLE, uci, uciLine } from './lesson.fixture';
import { opportunityMarks } from './marks';
import { withoutTrapAt } from './mistakes';
import {
  keptOpportunities,
  lessonOpportunities,
  opportunityRoutes,
  type RouteStep,
  setupBoards,
} from './opportunities';
import { lineKeys } from './select';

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
  popularity: { ratingBands: [1400], speeds: [], unanswered: 0, maia: [1500] },
  positions: Object.fromEntries(
    Object.entries(positions).map(([key, entry]) => [key, { variation, ...entry }]),
  ),
};

describe('opportunityRoutes', () => {
  it("steps each guide move, either side's, that heads for a marked mistake, by position", () => {
    // Each of Black's book moves here enters a position where White's mistake is played,
    // and White's moves before them lead there; 3...Nc6 after 2.Qh5 heads for none.
    const enters = (...sans: string[]): [Uci, RouteStep] => [
      uci(...sans),
      { kind: 'enters', to: at(...sans) },
    ];
    // Each of White's here leaves Black a move that enters one.
    const leads = (to: PositionKey, ...sans: string[]): [Uci, RouteStep] => [
      uci(...sans),
      { kind: 'leads', to, name: undefined, next: true },
    ];
    expect(opportunityRoutes(LESSON)).toEqual(
      new Map([
        [at('e4', 'e5', 'Nf3'), new Map([enters('e4', 'e5', 'Nf3', 'Nc6')])],
        [at('e4'), new Map([enters('e4', 'e5')])],
        [at('d4'), new Map([enters('d4', 'd5')])],
        [at('e4', 'e5'), new Map([leads(at('e4', 'e5', 'Nf3', 'Nc6'), 'e4', 'e5', 'Nf3')])],
        // Each toward its nearest.
        [at(), new Map([leads(at('e4', 'e5'), 'e4'), leads(at('d4', 'd5'), 'd4')])],
      ]),
    );
  });

  it('names a move on the way by its nearest set-up, worked out once per lesson', () => {
    const stafford = readShippedLesson('stafford');
    const d3 = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3'];
    const routes = opportunityRoutes(stafford);
    expect(routes.get(at('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6'))).toEqual(
      new Map([
        [
          uci('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6'),
          { kind: 'leads', to: at(...d3, 'Bc5'), name: 'Pin that backfires' },
        ],
      ]),
    );
    // White's move on the way leads there too.
    const nc6 = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6'];
    expect(routes.get(at(...nc6))?.get(uci(...nc6, 'Nxc6'))).toEqual({
      kind: 'leads',
      to: at(...d3, 'Bc5'),
      name: 'Pin that backfires',
    });
    expect(routes.get(at(...d3))?.get(uci(...d3, 'Bc5'))).toEqual({
      kind: 'enters',
      to: at(...d3, 'Bc5'),
    });
    // After 6.Be2, Black's 6...h5 sets the next trap.
    expect(routes.get(at(...d3, 'Bc5'))?.get(uci(...d3, 'Bc5', 'Be2'))).toMatchObject({
      kind: 'leads',
      next: true,
    });
    // Worked out once per lesson.
    expect(opportunityRoutes(stafford)).toBe(routes);
  });
});

describe('lessonOpportunities', () => {
  const list = lessonOpportunities(LESSON, 0, []).mistakes;

  it('keeps each list worked out, which `keptOpportunities` reads without walking', () => {
    // A copy, so no other test's walk of LESSON is kept for it.
    const lesson = { ...LESSON };
    expect(keptOpportunities(lesson, 0, uciLine('e4'))).toBeUndefined();
    const listed = lessonOpportunities(lesson, 0, uciLine('e4'));
    expect(keptOpportunities(lesson, 0, uciLine('e4'))).toBe(listed);
  });

  it('counts games past a position left out of the traps, to the next trap', () => {
    // Without 2.Qh5's trap after 1...e5 (40 of 100 games), only 3.Nxe5's (60% × 10%) is left.
    const without = withoutTrapAt(LESSON, at('e4', 'e5'));
    const afterE5 = (lesson: Lesson) =>
      lessonOpportunities(lesson, 0, uciLine('e4')).ahead.odds.get(uci('e4', 'e5'));
    expect(afterE5(without)?.chance).toBeCloseTo(0.06);
    expect(afterE5(LESSON)?.chance).toBeCloseTo(0.4 + 0.06);
    // One per lesson and position; a position with no trap leaves the lesson as it is.
    expect(withoutTrapAt(LESSON, at('e4', 'e5'))).toBe(without);
    expect(withoutTrapAt(LESSON, at('e4'))).toBe(LESSON);
  });

  it('gives how often the opponent falls into a trap after each move, its own share left out', () => {
    // After White's 1.e4 (half the games), Black's 1...e5 is met by the marked 2.Qh5 (40%),
    // or 2.Nf3 (60%) and then the marked 3.Nxe5 (10%).
    const start = lessonOpportunities(LESSON, 0, []).ahead.odds;
    expect(start.get(uci('e4'))).toEqual({
      next: '...e5',
      branches: [],
      more: 0,
      chance: expect.closeTo(0.46),
      // A trap without a name goes by its mistake.
      traps: [
        { name: 'Qh5?', chance: expect.closeTo(0.4) },
        { name: 'Nxe5?', chance: expect.closeTo(0.06) },
      ],
    });
    // At a trap, the next one ahead.
    const { ahead } = lessonOpportunities(LESSON, 0, uciLine('e4', 'e5'));
    expect(ahead.traps).toEqual(new Set([at('e4', 'e5'), at('e4', 'e5', 'Nf3', 'Nc6')]));
    expect(ahead.odds.get(uci('e4', 'e5', 'Nf3'))?.chance).toBeCloseTo(0.1);
    // The mistake itself has none.
    expect(ahead.odds.has(uci('e4', 'e5', 'Qh5'))).toBe(false);
    expect(lessonOpportunities(LESSON, undefined, []).ahead.odds.size).toBe(0);
  });

  it('says nothing of a trap past a position the band never counted, but at the board itself', () => {
    // Nobody asked what White plays after 2.Nf3 Nc6: an equal part each would be a guess.
    const guess = at('e4', 'e5', 'Nf3', 'Nc6');
    const uncountedAt = (key: PositionKey) => ({
      ...LESSON.positions[key],
      games: undefined,
      moves: LESSON.positions[key].moves.map((move) => ({ ...move, games: undefined })),
    });
    const uncounted: Lesson = {
      ...LESSON,
      positions: {
        ...LESSON.positions,
        [guess]: uncountedAt(guess),
      },
    };
    const oddsAt = (...sans: string[]) =>
      lessonOpportunities(uncounted, 0, uciLine(...sans)).ahead.odds;
    expect(
      oddsAt('e4')
        .get(uci('e4', 'e5'))
        ?.traps.map(({ name }) => name),
    ).toEqual(['Qh5?']);
    expect(oddsAt('e4', 'e5').size).toBe(0);
    // A reply there still says what counted games do next.
    const start = {
      ...uncounted,
      positions: { ...LESSON.positions, [at()]: uncountedAt(at()) },
    };
    expect(lessonOpportunities(start, 0, []).ahead.odds.get(uci('e4'))?.chance).toBeCloseTo(0.46);
  });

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
      lessonOpportunities(LESSON, 0, uciLine(...sans)).mistakes.map(({ san, reach, line }) => ({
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
    const unbanded = lessonOpportunities(LESSON, undefined, []).mistakes;
    expect(unbanded).toHaveLength(3);
    expect(
      unbanded.every(
        ({ reach, share, score }) =>
          reach === undefined && share === undefined && score === undefined,
      ),
    ).toBe(true);
  });

  it("lists none of the learner's own mistakes", () => {
    expect(lessonOpportunities(LESSON, 0, []).mistakes).not.toEqual([]);
    expect(lessonOpportunities({ ...LESSON, side: 'white' }, 0, []).mistakes).toEqual([]);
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
    expect(lessonOpportunities(offBook, 0, []).mistakes).toEqual([]);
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
    expect(lessonOpportunities(first, 0, []).mistakes.map(({ line }) => line)).toEqual([
      [uci('f3')],
    ]);
  });

  it("gives a reply the band doesn't count no share of the games, and Maia's estimate where few reach it", () => {
    // 1.e4 is White's only guide move, but 1.d4 and everything else leave the guide.
    const only = (e4: Partial<LessonMove>, games?: number[]): Lesson => ({
      ...LESSON,
      positions: {
        ...LESSON.positions,
        [at()]: { variation, moves: [{ uci: uci('e4'), ...e4 }], ...(games && { games }) },
      },
    });
    const reach = (lesson: Lesson) =>
      lessonOpportunities(lesson, 0, []).mistakes.find(({ san }) => san === 'Qh5')?.reach ?? 0;

    expect(reach(only({}, [200]))).toBe(0);
    expect(reach(only({ games: [100] }, [200]))).toBe(0.5);
    // Not measured (no total, or 0): the guide's only move takes every game.
    expect(reach(only({}))).toBe(1);
    expect(reach(only({}, [0]))).toBe(1);
    // Older answers without the position's total: the counted moves are the games, so 1.d4 gets none.
    const counted = only({ games: [100] });
    const entry = counted.positions[at()];
    const d4 = { ...entry, moves: [...entry.moves, { uci: uci('d4') }] };
    expect(reach({ ...counted, positions: { ...counted.positions, [at()]: d4 } })).toBe(1);
    // Fewer than 100 games reach the start: Maia's share stands in for theirs.
    expect(reach(only({ games: [10], estimate: [0.3] }, [20]))).toBeCloseTo(0.3);
  });

  it("lists no set-up the board came into by a move order the lesson doesn't hold", () => {
    // 5.d3 Bc5 reached through 4...Bc5 5.d3 dxc6, which the lesson doesn't play.
    const lesson = readShippedLesson('stafford');
    const line = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'Bc5', 'd3', 'dxc6');
    const { setups } = lessonOpportunities(lesson, 2, line);
    expect(setups.map(({ key }) => key)).not.toContain(lineKeys(line).at(-1));
  });

  it("ranks the Stafford lesson's set-ups for 1400 players by worth, not reach alone", () => {
    const lesson = readShippedLesson('stafford');
    const { setups, mistakes } = lessonOpportunities(lesson, 2, []);
    // Each listed mistake is on a measured set-up that makes no row in this band.
    const rows = new Set(setups.map(({ key }) => key));
    expect(mistakes.length).toBeGreaterThan(0);
    expect(mistakes.every(({ key }) => lesson.positions[key].setup && !rows.has(key))).toBe(true);
    expect(setups.every(({ score }) => score !== undefined)).toBe(true);
    const scores = setups.map(({ score }) => score!);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    for (const { key, line, entering, cues } of setups) {
      // Each line ends with the learner's entering move into the set-up, whose marks are its cues.
      expect(lineKeys(line).at(-1)).toBe(key);
      expect(entering.uci).toBe(line.at(-1));
      expect(cues.every(({ move }) => lesson.positions[key].moves.includes(move))).toBe(true);
    }
    const after = (...sans: string[]) =>
      uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', ...sans);
    const top = setups.slice(0, 3);
    expect(top.map(({ line }) => line)).toEqual([
      after('Nc3', 'Bc5', 'Bc4', 'Ng4'),
      after('Nc3', 'Bc5', 'Bc4', 'Ng4', 'O-O', 'Qh4'),
      after('Nc3', 'Bc5', 'Bc4', 'Ng4', 'O-O', 'Qh4', 'h3', 'Nxf2'),
    ]);
    // By what each pays, not by reach alone: 5...Bc5 after 5.Nc3 comes more often than 6...Ng4,
    // but from the start it first pays back the pawn 3...Nc6 gives.
    const bc5 = setups.find(({ line }) => line.join() === after('Nc3', 'Bc5').join())!;
    expect(setups.indexOf(bc5)).toBeGreaterThan(2);
    expect(bc5.reach).toBeGreaterThan(top[0].reach!);
    expect(top.map(({ cues }) => cues.some(({ mates }) => mates))).toEqual([false, true, false]);
    // The likeliest cue's punishing reply, from the guide: 7.O-O? Qh4 and 9.Qf3? Nxh3+.
    expect([top[0], top[2]].map(({ cues }) => cues[0].reply)).toEqual(['d8h4', 'f2h3']);
  });
});

describe('lessonOpportunities with measured set-ups', () => {
  /**
   * LESSON with 1...e5 measured as a set-up: 40% of its lines win outright
   * (2.Qh5), the rest stay at the set-up's best-play score. Black stands at
   * 50% at the start and before 1...e5 and 45% after it (White's 0.5 and
   * 0.55), so from the start 1...e5 pays 0.4 + 0.6 × 0.45 − 0.5.
   */
  const withSetup = (scores: Record<PositionKey, number | undefined> = {}): Lesson => {
    const bestPlay = { [at()]: 0.5, [at('e4')]: 0.5, [at('e4', 'e5')]: 0.55, ...scores };
    const positions = { ...LESSON.positions };
    for (const [key, white] of Object.entries(bestPlay))
      positions[key] = { ...positions[key], bestPlay: white };
    positions[at('e4', 'e5')] = {
      ...positions[at('e4', 'e5')],
      setup: { won: [0.4], score: [1], cost: [0] },
    };
    return { ...LESSON, positions };
  };
  const PAYOFF = 0.4 + 0.6 * 0.45 - 0.5;

  it('lists a set-up by reach × payoff, its marks as cues, ahead of the mistakes no set-up holds', () => {
    const { setups, mistakes } = lessonOpportunities(withSetup(), 0, []);
    expect(mistakes.map(({ san }) => san)).toEqual(['Nxe5', 'c4']);
    expect(setups).toHaveLength(1);
    const [e5] = setups;
    expect(e5).toMatchObject({
      key: at('e4', 'e5'),
      san: 'e5',
      line: uciLine('e4', 'e5'),
      reach: 0.5,
      trapped: 0.4,
    });
    expect(e5.entering.uci).toBe(uci('e4', 'e5'));
    expect(e5.payoff).toBeCloseTo(PAYOFF);
    expect(e5.gain).toBeCloseTo(PAYOFF / 0.4);
    expect(e5.score).toBeCloseTo(0.5 * PAYOFF);
    expect(e5.cues).toEqual([
      expect.objectContaining({ san: 'Qh5', next: at('e4', 'e5', 'Qh5'), share: 0.4 }),
    ]);
  });

  it("stays listed while the board is at it, at reach 1, and drops out once it's answered", () => {
    const lesson = withSetup();
    const [atIt] = lessonOpportunities(lesson, 0, uciLine('e4', 'e5')).setups;
    expect(atIt).toMatchObject({ line: uciLine('e4', 'e5'), reach: 1 });
    expect(lessonOpportunities(lesson, 0, uciLine('e4', 'e5', 'Qh5')).setups).toEqual([]);
  });

  it("counts from the board's score where it stands higher, and lists nothing that pays too little", () => {
    // At 1.e4 Black stands at 56%, over the 50% before 1...e5.
    const [higher] = lessonOpportunities(withSetup({ [at('e4')]: 0.44 }), 0, uciLine('e4')).setups;
    expect(higher.payoff).toBeCloseTo(PAYOFF - 0.06);
    // At 66.5% the set-up pays half a point, under the live floor: no row, and its mark keeps a row of its own.
    const none = lessonOpportunities(withSetup({ [at('e4')]: 0.335 }), 0, uciLine('e4'));
    expect(none.setups).toEqual([]);
    expect(none.mistakes.map(({ key }) => key)).toContain(higher.key);
  });

  it('lists no set-up that traps nothing in the band, and its mark keeps a row of its own', () => {
    const lesson = withSetup();
    const key = at('e4', 'e5');
    const trapsNothing: Lesson = {
      ...lesson,
      positions: {
        ...lesson.positions,
        [key]: { ...lesson.positions[key], setup: { won: [0], score: [0], cost: [0] } },
      },
    };
    const { setups, mistakes } = lessonOpportunities(trapsNothing, 0, []);
    expect(setups).toEqual([]);
    expect(mistakes.map(({ san }) => san)).toContain('Qh5');
  });

  it('names the boards whose list shows a set-up: it and every position its guide moves lead to it from', () => {
    // Past the set-up, and on 1.d4, no set-up lies ahead.
    expect(setupBoards(withSetup())).toEqual(new Set([at('e4', 'e5'), at('e4'), at()]));
  });

  it("doesn't walk a move that isn't legal, so the checker can take any lesson", () => {
    // White's 2.e4 on Black's turn, which chessops would play anyway, onto a board set up here.
    const from = 'rnbqkbnr/pppp1ppp/8/4p3/8/8/PPPPPPPP/RNBQKBNR b KQkq -';
    const illegal = readPositionKey(from)!;
    illegal.play(parseUci('e2e4')!);
    const to = positionKey(illegal);
    const lesson = withSetup();
    const { variation } = lesson.positions[at()];
    const positions = {
      ...lesson.positions,
      [from]: { variation, moves: [{ uci: 'e2e4', book: true }] },
      [to]: { variation, moves: [], setup: { won: [0.4], score: [1], cost: [0] } },
    };
    expect(setupBoards({ ...lesson, positions })).not.toContain(from);
  });

  it('lists a set-up unscored where a score it counts from is missing, or without a band', () => {
    // The board's, the one before the entering move, or the set-up's.
    for (const unsearched of [at(), at('e4'), at('e4', 'e5')]) {
      const [unscored] = lessonOpportunities(withSetup({ [unsearched]: undefined }), 0, []).setups;
      expect(unscored.reach).toBe(0.5);
      expect([unscored.payoff, unscored.score]).toEqual([undefined, undefined]);
    }
    const [unbanded] = lessonOpportunities(withSetup(), undefined, []).setups;
    expect([unbanded.reach, unbanded.payoff, unbanded.score]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("takes the guide's first entering move where two lead in equally, whatever the counts", () => {
    // 1.e4 e5 2.Nf3 Nc6 and 1.e4 Nc6 2.Nf3 e5 reach one set-up; Black's games play 1...Nc6 more.
    const into = at('e4', 'e5', 'Nf3', 'Nc6');
    const bf = (sans: string[], san: string, games: number) =>
      move(sans, san, games, { book: true });
    const lesson: Lesson = {
      ...LESSON,
      positions: Object.fromEntries(
        Object.entries({
          [at()]: { moves: [move([], 'e4', 100)], games: [100] },
          [at('e4')]: {
            moves: [bf(['e4'], 'e5', 10), bf(['e4'], 'Nc6', 90)],
            games: [100],
          },
          [at('e4', 'e5')]: { moves: [move(['e4', 'e5'], 'Nf3', 10)], games: [10] },
          [at('e4', 'Nc6')]: { moves: [move(['e4', 'Nc6'], 'Nf3', 90)], games: [90] },
          [at('e4', 'e5', 'Nf3')]: {
            moves: [bf(['e4', 'e5', 'Nf3'], 'Nc6', 10)],
            games: [10],
            bestPlay: 0.5,
          },
          [at('e4', 'Nc6', 'Nf3')]: {
            moves: [bf(['e4', 'Nc6', 'Nf3'], 'e5', 90)],
            games: [90],
            bestPlay: 0.5,
          },
          [into]: {
            moves: [
              move(['e4', 'e5', 'Nf3', 'Nc6'], 'Ng5', 30, mistake({ cost: 0.3 })),
              move(['e4', 'e5', 'Nf3', 'Nc6'], 'Bc4', 70),
            ],
            games: [100],
            bestPlay: 0.55,
            setup: { won: [0.3], score: [1], cost: [0] },
          },
        }).map(([key, entry]) => [key, { variation, ...entry }]),
      ),
    };
    const [row] = lessonOpportunities(lesson, 0, []).setups;
    expect(row).toMatchObject({ line: uciLine('e4', 'e5', 'Nf3', 'Nc6'), san: 'Nc6', reach: 1 });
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
      list.mistakes.map(opportunityMarks([LESSON], progress).ofMistake).filter(Boolean);
    expect(marks(marked([]))).toEqual([]);
    expect(marks(marked([], [at('e4', 'e5', 'Qh5')]))).toEqual(['seen']);
    expect(marks(marked([at('e4', 'e5', 'Qh5', 'Nc6')]))).toEqual(['passed']);
  });
});
