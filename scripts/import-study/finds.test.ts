import { describe, expect, it } from '@jest/globals';

import { checkLesson } from '@/lesson/check';
import type { Idea, Lesson, LessonMove, LessonPosition, PositionKey } from '@/lesson/lesson';
import { keyAfter, readShippedLesson, uci, uciLine } from '@/lesson/lesson.fixture';
import { mistakeLine } from '@/lesson/mistakes';
import {
  keyTurn,
  lineSans,
  numberedLine,
  parsePosition,
  playLine,
  positionKey,
} from '@/game/replay';
import { RATING_BANDS } from '@/lichess/explorer';
import { MIN_GAMES } from '@/opportunity/limits';
import { at as reached, START } from '@/opportunity/opportunity.fixture';
import { known, OPENING } from '@/opportunity/setups.fixture';
import { walkTo } from '@/opportunity/walk';

import type { FinderHost } from './finderHost';
import { addPathCounts, gainByBand, type LessonFind, recountCounted, withFinds } from './finds';
import { at, testLesson } from './fixture';
import { type Explorer } from './popularity';

/** Black's lesson 1.e4 e5 2.Nf3, with `extra` positions. */
const lessonWith = (extra: Record<PositionKey, LessonPosition> = {}): Lesson => ({
  ...testLesson<Idea>({
    [keyAfter()]: at([{ uci: uci('e4') }]),
    [keyAfter('e4')]: at([{ uci: uci('e4', 'e5'), book: true }]),
    [keyAfter('e4', 'e5')]: at([{ uci: uci('e4', 'e5', 'Nf3') }]),
    ...extra,
  }),
  popularity: { ratingBands: RATING_BANDS, speeds: ['blitz'], date: '2026-11-25' },
});

/** The find 2.Ba6? bxa6 (or 2...Nxa6) 3.Nf3 Nc6, after `line`. */
const BA6: LessonFind = {
  find: {
    line: uciLine('e4', 'e5'),
    mistake: uci('e4', 'e5', 'Ba6'),
    replies: [uci('e4', 'e5', 'Ba6', 'bxa6'), uci('e4', 'e5', 'Ba6', 'Nxa6')],
    payoff: uciLine('e4', 'e5', 'Ba6', 'bxa6', 'Nf3', 'Nc6').slice(4),
    disagreements: [],
    end: 1,
    holds: true,
    reach: 0.1,
    onGuide: true,
    share: 0.2,
    cost: 0.4321,
    found: 0.5,
    gain: 0.2,
    score: 0.02,
  },
  gain: [0.31234, 0.2, 0.1, 0.05, 0],
};

const movesAt = (lesson: Lesson, ...sans: string[]) => lesson.positions[keyAfter(...sans)].moves;

describe('withFinds', () => {
  it("marks the mistake, books the replies and the learner's Act III moves, and stores no line the guide gives", () => {
    const lesson = withFinds(lessonWith(), [BA6]);

    expect(movesAt(lesson, 'e4', 'e5')).toEqual([
      { uci: uci('e4', 'e5', 'Nf3') },
      { uci: uci('e4', 'e5', 'Ba6'), mistake: { cost: 0.432, gain: [0.312, 0.2, 0.1, 0.05, 0] } },
    ]);
    expect(movesAt(lesson, 'e4', 'e5', 'Ba6')).toEqual([
      { uci: uci('e4', 'e5', 'Ba6', 'bxa6'), book: true, found: true },
      { uci: uci('e4', 'e5', 'Ba6', 'Nxa6'), book: true, found: true },
    ]);
    expect(movesAt(lesson, 'e4', 'e5', 'Ba6', 'bxa6')).toEqual([
      { uci: uci('e4', 'e5', 'Ba6', 'bxa6', 'Nf3') },
    ]);
    expect(movesAt(lesson, 'e4', 'e5', 'Ba6', 'bxa6', 'Nf3')).toEqual([
      { uci: uci('e4', 'e5', 'Ba6', 'bxa6', 'Nf3', 'Nc6'), book: true, found: true },
    ]);
    const marked = movesAt(lesson, 'e4', 'e5')[1];
    expect(mistakeLine(lesson, keyAfter('e4', 'e5'), marked)).toEqual(
      uciLine('e4', 'e5', 'Ba6', 'bxa6', 'Nf3', 'Nc6').slice(2),
    );
    expect(checkLesson(lesson)).toEqual([]);
  });

  it('stores the line where Act III ends before the guide does', () => {
    // The guide already goes on past 3...Nc6 with 4.Nc3.
    const lesson = withFinds(
      lessonWith({
        [keyAfter('e4', 'e5', 'Ba6', 'bxa6', 'Nf3', 'Nc6')]: at([
          { uci: uci('e4', 'e5', 'Ba6', 'bxa6', 'Nf3', 'Nc6', 'Nc3') },
        ]),
      }),
      [BA6],
    );
    expect(movesAt(lesson, 'e4', 'e5')[1].mistake?.line).toEqual(
      uciLine('e4', 'e5', 'Ba6', 'bxa6', 'Nf3', 'Nc6').slice(3),
    );
  });

  it("adds the opponent's Act I replies the guide lacks, and refuses a learner move it lacks", () => {
    const d3: LessonFind = {
      ...BA6,
      find: {
        ...BA6.find,
        line: uciLine('e4', 'e5', 'd3', 'Nc6'),
        mistake: uci('e4', 'e5', 'd3', 'Nc6', 'Qh5'),
        replies: [uci('e4', 'e5', 'd3', 'Nc6', 'Qh5', 'Nf6')],
        payoff: [],
      },
    };
    const guided = lessonWith({
      [keyAfter('e4', 'e5', 'd3')]: at([{ uci: uci('e4', 'e5', 'd3', 'Nc6'), book: true }]),
    });
    expect(movesAt(withFinds(guided, [d3]), 'e4', 'e5').map((move) => move.uci)).toEqual([
      uci('e4', 'e5', 'Nf3'),
      uci('e4', 'e5', 'd3'),
    ]);
    expect(() => withFinds(lessonWith(), [d3])).toThrow('which the guide lacks there');
  });

  it("takes a learner move an earlier find booked as the guide's", () => {
    // 2...Nxa6, a reply 2.Ba6? books, then 3.Qh5? Nf6.
    const qh5: LessonFind = {
      ...BA6,
      find: {
        ...BA6.find,
        line: uciLine('e4', 'e5', 'Ba6', 'Nxa6'),
        mistake: uci('e4', 'e5', 'Ba6', 'Nxa6', 'Qh5'),
        replies: [uci('e4', 'e5', 'Ba6', 'Nxa6', 'Qh5', 'Nf6')],
        payoff: [],
      },
    };
    const lesson = withFinds(lessonWith(), [BA6, qh5]);
    expect(movesAt(lesson, 'e4', 'e5', 'Ba6', 'Nxa6')[0].mistake?.cost).toBe(0.432);
  });

  it('only measures a mistake the guide already marks, keeping its line and verdict', () => {
    const marked: LessonMove = {
      uci: uci('e4', 'e5', 'Ba6'),
      mistake: { verdict: 'losesMaterial' },
    };
    const lesson = lessonWith({
      [keyAfter('e4', 'e5', 'Ba6')]: at([
        { uci: uci('e4', 'e5', 'Ba6', 'Nxa6'), book: true, found: true },
      ]),
    });
    const withMark = {
      ...lesson,
      positions: {
        ...lesson.positions,
        [keyAfter('e4', 'e5')]: at([{ uci: uci('e4', 'e5', 'Nf3') }, marked]),
      },
    };
    const measured = withFinds(withMark, [BA6]);
    expect(movesAt(measured, 'e4', 'e5')[1].mistake).toEqual({
      verdict: 'losesMaterial',
      cost: 0.432,
      gain: [0.312, 0.2, 0.1, 0.05, 0],
    });
    expect(movesAt(measured, 'e4', 'e5', 'Ba6')).toEqual(movesAt(withMark, 'e4', 'e5', 'Ba6'));
  });
});

describe('addPathCounts', () => {
  it("writes one answer's counts and total on each position of a find's path", async () => {
    const lesson = withFinds(lessonWith(), [BA6]);
    const asked: string[] = [];
    const explorer: Explorer = async (key, band, options) => {
      asked.push(`${band} ${key} ${options?.total}`);
      return { counts: { [uci('e4', 'e5', 'Ba6', 'bxa6')]: band, e2e4: band }, total: band * 3 };
    };
    const counted = await addPathCounts(lesson, [BA6], explorer);

    const cue = counted.positions[keyAfter('e4', 'e5', 'Ba6')];
    expect(cue.games).toEqual([3000, 3600, 4200, 4800, 5400]);
    expect(cue.moves.map((move) => move.games)).toEqual([
      [1000, 1200, 1400, 1600, 1800],
      [0, 0, 0, 0, 0],
    ]);
    // Every position a path move is played in: 1.e4's, 1...e5's, 2.Ba6's, 2...bxa6's, 3.Nf3's and 3...Nc6's.
    expect(asked).toHaveLength(6 * RATING_BANDS.length);
    expect(asked.every((request) => request.endsWith('true'))).toBe(true);
    expect(counted.positions[keyAfter('e4', 'e5', 'Ba6', 'bxa6', 'Nf3', 'Nc6')]).toBeUndefined();
  });

  it("keeps the line it counted where the counts would change the guide's choice", async () => {
    const lesson = withFinds(lessonWith(), [BA6]);
    // At the cue 2...Nxa6 turns out far more played than the best reply 2...bxa6.
    const explorer: Explorer = async () => ({
      counts: { [uci('e4', 'e5', 'Ba6', 'Nxa6')]: 1000, [uci('e4', 'e5', 'Ba6', 'bxa6')]: 10 },
      total: 1010,
    });
    const counted = await addPathCounts(lesson, [BA6], explorer);
    const marked = movesAt(counted, 'e4', 'e5')[1];
    expect(mistakeLine(counted, keyAfter('e4', 'e5'), marked)).toEqual(
      uciLine('e4', 'e5', 'Ba6', 'bxa6', 'Nf3', 'Nc6').slice(2),
    );
  });

  it("counts the guide's line where the guide already marked the mistake", async () => {
    const lesson = lessonWith({
      [keyAfter('e4', 'e5')]: at([
        { uci: uci('e4', 'e5', 'Nf3') },
        { uci: uci('e4', 'e5', 'Ba6'), mistake: { verdict: 'losesMaterial' } },
      ]),
    });
    const asked = new Set<string>();
    const explorer: Explorer = async (key) => {
      asked.add(key);
      return { counts: {}, total: 0 };
    };
    // The mark plays the guide's line, which ends at 2.Ba6: the find's own Act III is never counted.
    await addPathCounts(withFinds(lesson, [BA6]), [BA6], explorer);
    expect([...asked].sort()).toEqual([keyAfter(), keyAfter('e4'), keyAfter('e4', 'e5')].sort());
  });

  it('counts a mark no find made at its own position and its cue, and nowhere else on its path', async () => {
    const lesson = lessonWith({
      [keyAfter('e4', 'e5')]: at([
        { uci: uci('e4', 'e5', 'Nf3') },
        { uci: uci('e4', 'e5', 'Ba6'), mistake: { verdict: 'losesMaterial' } },
      ]),
      [keyAfter('e4', 'e5', 'Ba6')]: at([{ uci: uci('e4', 'e5', 'Ba6', 'Nxa6'), book: true }]),
    });
    const asked = new Set<string>();
    const counted = await addPathCounts(lesson, [], async (key) => {
      asked.add(key);
      return { counts: { [uci('e4', 'e5', 'Ba6', 'Nxa6')]: 7 }, total: 9 };
    });
    expect([...asked].sort()).toEqual([keyAfter('e4', 'e5'), keyAfter('e4', 'e5', 'Ba6')].sort());
    expect(counted.positions[keyAfter('e4', 'e5', 'Ba6')].games).toEqual(RATING_BANDS.map(() => 9));
  });

  it('asks nothing at a cue the tree has no position for, as after a one-move trap', async () => {
    const lesson = lessonWith({
      [keyAfter('e4', 'e5')]: at([
        { uci: uci('e4', 'e5', 'Nf3') },
        { uci: uci('e4', 'e5', 'Ba6'), mistake: { verdict: 'losesMaterial' } },
      ]),
    });
    const asked = new Set<string>();
    await addPathCounts(lesson, [], async (key) => {
      asked.add(key);
      return { counts: {}, total: 9 };
    });
    expect([...asked]).toEqual([keyAfter('e4', 'e5')]);
  });

  it('refuses a mark whose stored line plays a move the tree lacks', async () => {
    const lesson = lessonWith({
      [keyAfter('e4', 'e5')]: at([
        { uci: uci('e4', 'e5', 'Nf3') },
        {
          uci: uci('e4', 'e5', 'Ba6'),
          mistake: {
            verdict: 'losesMaterial',
            line: uciLine('e4', 'e5', 'Ba6', 'bxa6', 'Nf3').slice(3),
          },
        },
      ]),
    });
    const explorer: Explorer = async () => ({ counts: {}, total: 0 });
    // The line goes 2...bxa6 3.Nf3, but the tree has no position after 2.Ba6.
    await expect(addPathCounts(withFinds(lesson, [BA6]), [BA6], explorer)).rejects.toThrow(
      'which the tree lacks',
    );
    // The position after 2.Ba6 is in the tree, but without 2...bxa6.
    const withCue = {
      ...lesson,
      positions: {
        ...lesson.positions,
        [keyAfter('e4', 'e5', 'Ba6')]: at([
          { uci: uci('e4', 'e5', 'Ba6', 'Nxa6'), book: true, found: true },
        ]),
      },
    };
    await expect(addPathCounts(withFinds(withCue, [BA6]), [BA6], explorer)).rejects.toThrow(
      `plays ${uci('e4', 'e5', 'Ba6', 'bxa6')}, which the tree lacks`,
    );
  });
});

describe('recountCounted', () => {
  it("asks again about every counted position, a find's path included, and no other", async () => {
    const explorer: Explorer = async () => ({ counts: { e2e4: 1 }, total: 1 });
    const counted = await addPathCounts(withFinds(lessonWith(), [BA6]), [BA6], explorer);
    const asked = new Set<string>();
    const recounted = await recountCounted(counted, async (key) => {
      asked.add(key);
      return { counts: { e2e4: 2 }, total: 2 };
    });
    const path = [keyAfter(), keyAfter('e4'), keyAfter('e4', 'e5'), keyAfter('e4', 'e5', 'Ba6')];
    const rest = [keyAfter('e4', 'e5', 'Ba6', 'bxa6'), keyAfter('e4', 'e5', 'Ba6', 'bxa6', 'Nf3')];
    expect([...asked].sort()).toEqual([...path, ...rest].sort());
    expect(recounted.positions[keyAfter()].games).toEqual(RATING_BANDS.map(() => 2));
  });
});

describe('the Stafford lesson', () => {
  // Piece B's report rows for the 1400 band (yarn opportunities stafford): a rebuild whose finds drift fails here.
  it("marks the finds of the opportunities report's 1400 band, and the mistakes its set-ups trap", () => {
    const lesson = readShippedLesson('stafford');
    const start = parsePosition(lesson.start)!;
    const lines = new Map<PositionKey, string[]>([[positionKey(start), []]]);
    const marked: string[] = [];
    const markedAt = new Set<PositionKey>();
    // Breadth-first over the tree, naming each marked move by its line from the start.
    for (const [key, line] of lines) {
      for (const move of lesson.positions[key]?.moves ?? []) {
        const moves = [...line, move.uci];
        const next = [...playLine(moves, start.clone())].at(-1)!.key;
        if (!lines.has(next)) lines.set(next, moves);
        if (!move.mistake) continue;
        marked.push(numberedLine(lineSans(moves, start)));
        markedAt.add(key);
      }
    }
    // The 1400 band's finds, each the other side's mistake on a measured set-up, as every mark is.
    expect(marked).toEqual(
      expect.arrayContaining([
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.Nc3 Bc5 6.d3',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.Nc3 Bc5 6.Bc4',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.d3 Bc5 6.Bg5',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.e5 Ne4 6.d3',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.d3 Bc5 6.Be2 h5 7.O-O',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.d3 Bc5 6.Be2 h5 7.Bg5',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.d3 Bc5 6.h3 Bxf2+ 7.Kxf2 Nxe4+ 8.Ke1',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.e5 Ne4 6.d4 Qh4 7.g3',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.Nc3 Bc5 6.d4',
        '1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.e5 Ne4 6.Bc4',
      ]),
    );
    // A rebuild that marks more or fewer mistakes fails here too.
    expect(marked).toHaveLength(138);
    expect([...markedAt].filter((key) => !lesson.positions[key].setup)).toEqual([]);
    expect([...markedAt].filter((key) => keyTurn(key) === lesson.side)).toEqual([]);
    // Every measured set-up holds a mark.
    const setups = Object.keys(lesson.positions).filter((key) => lesson.positions[key].setup);
    expect(setups.filter((key) => !markedAt.has(key))).toEqual([]);
  });
});

describe('gainByBand', () => {
  it("takes Maia's estimate in a band where too few games reach the cue", async () => {
    // After 6.Bg5? in the Stafford, 6...Nxe4 mates, and every game counted plays it.
    const cue = walkTo(START, reached(`${OPENING} d3 Bc5 Bg5`).line)!;
    const [thin] = RATING_BANDS;
    const explorer: Explorer = async (_key, band) => {
      const games = band === thin ? MIN_GAMES - 1 : MIN_GAMES;
      return { counts: { f6e4: games }, total: games };
    };
    const host: FinderHost = { answers: known, answer: async () => {}, stop: () => {} };

    const [estimated, ...counted] = await gainByBand(host, cue, explorer);
    // Maia's players miss the mate some of the time; the counted games never do.
    expect(estimated).toBeGreaterThan(0);
    expect(counted).toEqual(RATING_BANDS.slice(1).map(() => 0));
  });
});
