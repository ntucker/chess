import { describe, expect, it } from '@jest/globals';
import { INITIAL_FEN } from 'chessops/fen';

import { positionHash } from '@/progress/progress';

import { linePlace, walkClean } from './cleanRun';
import { countedBranches, guideWalk, sourceWalk } from './guideWalk';
import type { Lesson, SetupNode } from './lesson';
import { keyAfter, readShippedLesson, uci, uciLine } from './lesson.fixture';
import { guideMarks, steering } from './marks';
import { guideOrder } from './mistakes';
import { BC5, START, storingLines } from './opportunityGuide.fixture';
import { type GuideReply, guideOf, guideRows, opportunityGuide } from './opportunityGuide';
import { bookMoves, candidates } from './select';
import { setupTree } from './setupTree';

const STAFFORD = readShippedLesson('stafford');
const BAND_1400 = STAFFORD.popularity!.ratingBands.indexOf(1400);
const GUIDE = opportunityGuide(STAFFORD, keyAfter(...BC5), BAND_1400)!;
const WALK = guideWalk(STAFFORD, GUIDE);

const movesAt = (sans: string[]) => WALK.positions[keyAfter(...sans)]?.moves.map(({ uci }) => uci);

describe('guideWalk', () => {
  it("keeps the lesson's book move beside the guide's: 6.Be2 Ng4 is guided, 6…h5 book", () => {
    const at = [...BC5, 'Be2'];
    expect(STAFFORD.positions[keyAfter(...at)].moves.find(({ book }) => book)?.uci).toBe(
      uci(...at, 'h5'),
    );
    expect(WALK.positions[keyAfter(...at)].moves).toEqual([
      expect.objectContaining({ uci: uci(...at, 'Ng4'), guided: true }),
      expect.objectContaining({ uci: uci(...at, 'h5'), book: true }),
    ]);
    expect(WALK.positions[keyAfter(...at)].moves[0].book).toBeUndefined();
    expect(bookMoves(WALK, uciLine(...at, 'h5')).at(-1)).toBe('book');
  });

  it("follows the guide's answer, not the book's, in a mistake's line: 6.Be2 Ng4", () => {
    expect(guideOrder(WALK, keyAfter(...BC5, 'Be2'), 'black')[0].uci).toBe(
      uci(...BC5, 'Be2', 'Ng4'),
    );
  });

  it('ends the line at a book move the guide goes on without: 6.Be2 h5', () => {
    const at = keyAfter(...BC5, 'Be2', 'h5');
    expect(STAFFORD.positions[at].moves.length).toBeGreaterThan(0);
    expect(linePlace(WALK, at)).toBe('end');
    expect(WALK.positions[at]).toEqual({ ...STAFFORD.positions[at], moves: [] });
  });

  it('keeps a move the lesson books a book move: 6.Bg5 Nxe4', () => {
    expect(WALK.positions[keyAfter(...BC5, 'Bg5')].moves).toEqual([
      expect.objectContaining({ uci: uci(...BC5, 'Bg5', 'Nxe4'), book: true }),
    ]);
  });

  it('keeps only the moves that get to the set-up before it', () => {
    expect(movesAt(BC5.slice(0, -1))).toEqual([uci(...BC5)]);
    expect(movesAt(BC5.slice(0, -2))).toEqual([uci(...BC5.slice(0, -1))]);
  });

  it("plays every row the guide shows, nested set-ups' own lines too", () => {
    const shown = guideRows(GUIDE).filter((row): row is GuideReply => row !== undefined);
    // 6.Be2 Ng4 7.O-O h5 is a set-up with lines of its own, which go on past 5…Bc5's.
    expect(shown.map(({ next }) => next)).toContain(
      keyAfter(...BC5, 'Be2', 'Ng4', 'O-O', 'h5', 'h3', 'Qd6'),
    );
    for (const { after, answer } of shown.filter(({ answer }) => answer))
      expect(WALK.positions[after]?.moves.map(({ uci }) => uci)).toContain(answer!.uci);
  });

  it('ends a line where the guide does: no reply after 6.Be2 Ng4 7.Bxg4 Qh4 8.Qf3 Qxg4 leads to a trap', () => {
    const line = [...BC5, 'Be2', 'Ng4', 'Bxg4', 'Qh4', 'Qf3', 'Qxg4'];
    // The stored lines go on: 9.Qg3 is stored after 8...Qxg4.
    const stored = uciLine(...line)
      .slice(BC5.length)
      .reduce<SetupNode | undefined>(
        (node, move) => node?.moves.find(({ uci }) => uci === move)?.then,
        setupTree(STAFFORD, GUIDE.key),
      );
    expect(stored?.moves.map(({ uci }) => uci)).toContain(uci(...line, 'Qg3'));
    expect(linePlace(WALK, keyAfter(...line))).toBe('end');
    expect(WALK.positions[keyAfter(...line, 'Qg3')]).toBeUndefined();
  });

  it('leaves the lesson as it is, and is the same walk asked again', () => {
    const at = keyAfter(...BC5, 'Be2');
    expect(STAFFORD.positions[at].moves.map(({ uci }) => uci)).toEqual([uci(...BC5, 'Be2', 'h5')]);
    expect(guideWalk(STAFFORD, GUIDE)).toBe(WALK);
  });

  it('ends each line where the stored lines stop: 6.Bg5 Nxe4 7.Bxd8 Bxf2+ is mate', () => {
    const mate = keyAfter(...BC5, 'Bg5', 'Nxe4', 'Bxd8', 'Bxf2+');
    expect(linePlace(WALK, mate)).toBe('end');
    expect(linePlace(WALK, keyAfter(...BC5))).toBe('inside');
  });

  it("takes no counts at a line's end, where another line may go on with its own", () => {
    const end = [...BC5, 'h3', 'Nxe4'];
    const line: SetupNode = {
      moves: [
        {
          uci: uci(...BC5, 'h3'),
          then: { moves: [{ uci: uci(...end), then: { games: [3], moves: [] } }] },
        },
      ],
    };
    const lesson = storingLines(STAFFORD, BC5, line);
    const guide = opportunityGuide(lesson, keyAfter(...BC5), BAND_1400)!;
    const ended = guideWalk(lesson, guide).positions[keyAfter(...end)];
    expect(ended).toEqual(expect.objectContaining({ moves: [] }));
    expect(ended.games).toBeUndefined();
  });

  it("lists the replies a run passes: those 10% or more of every band's games", () => {
    expect(countedBranches(WALK, GUIDE).map(({ move }) => move.san)).toEqual([
      'Be2',
      'h3',
      'Bg5',
      'Be3',
    ]);
  });
});

describe('guideMarks', () => {
  it('passes a branch once every line end that counts below it is passed', () => {
    const bg5 = GUIDE.replies.find(({ move }) => move.san === 'Bg5')!;
    const ends: string[] = [];
    walkClean(WALK, bg5.after, (key) => (ends.push(key), true));
    expect(ends.length).toBeGreaterThan(0);
    const progress = { seen: [], passed: ends.map(positionHash) };
    const marks = guideMarks(WALK, progress, GUIDE);
    expect(marks.get(bg5.id)).toBe('passed');
    expect(marks.get(GUIDE.replies.find(({ move }) => move.san === 'Be2')!.id)).toBeUndefined();
  });
});

describe('steering in a guide', () => {
  const run = { mode: 'practice', clean: true, line: [] } as const;
  const choose = (passed: string[], sans: string[]) =>
    steering(WALK, { seen: [], passed }, run)!(
      candidates(WALK, keyAfter(...sans), BAND_1400),
      keyAfter(...sans),
    )?.san;

  it('plays the move before the entering move, the only one the walk has there', () => {
    expect(choose([], BC5.slice(0, -2))).toBe(BC5.at(-2));
  });

  it('steers past a reply whose lines are all passed', () => {
    const be2 = GUIDE.replies.find(({ move }) => move.san === 'Be2')!;
    const ends: string[] = [];
    walkClean(WALK, be2.after, (key) => (ends.push(positionHash(key)), true));
    expect(choose([], BC5)).toBe('Be2');
    expect(choose(ends, BC5)).toBe('h3');
  });
});

describe('sourceWalk', () => {
  // A saved set-up at 5.d3 Bc5, measured by one source: its own shares, not the lesson's games.
  const saved = guideOf(INITIAL_FEN, uciLine(...BC5), [
    { uci: uci(...BC5, 'Be2'), share: 0.5, answer: uci(...BC5, 'Be2', 'Ng4') },
    { uci: uci(...BC5, 'h3'), share: 0.3, answer: uci(...BC5, 'h3', 'Bxf2+') },
    { uci: uci(...BC5, 'a3'), share: 0.15 },
    { uci: uci(...BC5, 'Bg5'), share: 0.05, cost: 0.6, answer: uci(...BC5, 'Bg5', 'Nxe4') },
  ]);
  const walk = sourceWalk(STAFFORD, saved);

  it("counts each reply by its source's share alone: 10% or more, not the lesson's games", () => {
    const moves = walk.positions[keyAfter(...BC5)].moves;
    expect(moves.every(({ games }) => games === undefined)).toBe(true);
    expect(moves.map(({ share }) => share)).toEqual([0.5, 0.3, 0.15, 0.05]);
    // The lesson's own walk counts 6.Bg5 by its games; this source plays it 5% of the time.
    expect(countedBranches(walk, saved).map(({ move }) => move.san)).toEqual(['Be2', 'h3', 'a3']);
  });

  it("drops the lesson's Maia estimates with its games, so sources never mix", () => {
    const at = keyAfter(...BC5);
    const estimated: Lesson = {
      ...STAFFORD,
      positions: {
        ...STAFFORD.positions,
        [at]: {
          ...STAFFORD.positions[at],
          moves: STAFFORD.positions[at].moves.map((move) => ({ ...move, estimate: [500] })),
        },
      },
    };
    const moves = sourceWalk(estimated, saved).positions[at].moves;
    expect(moves.every(({ estimate }) => estimate === undefined)).toBe(true);
  });

  it("keeps the route's own counts, its answers guide moves beside the book's and its mistakes' costs", () => {
    const route = keyAfter(...BC5.slice(0, -1));
    expect(walk.positions[route].moves).toEqual([
      expect.objectContaining({ uci: uci(...BC5), games: expect.any(Array) }),
    ]);
    expect(walk.positions[keyAfter(...BC5, 'Be2')].moves).toEqual([
      expect.objectContaining({ uci: uci(...BC5, 'Be2', 'Ng4'), guided: true }),
      expect.objectContaining({ uci: uci(...BC5, 'Be2', 'h5'), book: true }),
    ]);
    expect(linePlace(walk, keyAfter(...BC5, 'Be2', 'h5'))).toBe('end');
    const bg5 = walk.positions[keyAfter(...BC5)].moves.find(({ share }) => share === 0.05);
    // The lesson marks 6.Bg5 itself: its own mistake stays.
    const { mistake } = guideMoveAt(...BC5, 'Bg5');
    expect(mistake).toBeDefined();
    expect(bg5?.mistake).toBe(mistake);
  });

  it('ends each line where the guide stops, and is the same walk asked again', () => {
    expect(linePlace(walk, keyAfter(...BC5, 'a3'))).toBe('end');
    expect(linePlace(walk, keyAfter(...BC5, 'Be2', 'Ng4'))).toBe('end');
    // A save read again from the device is a new object with the same tree: the run goes on.
    expect(sourceWalk(STAFFORD, { ...saved, replies: [...saved.replies] })).toBe(walk);
    // Nor does a field the walk doesn't read.
    const named = saved.replies.map((reply) => ({ ...reply, best: !reply.best }));
    expect(sourceWalk(STAFFORD, { ...saved, replies: named })).toBe(walk);
    // A measure that changed the tree is walked again.
    const remeasured = { ...saved, replies: saved.replies.slice(0, 1) };
    expect(sourceWalk(STAFFORD, remeasured).positions[keyAfter(...BC5)].moves).toHaveLength(1);
  });

  it("puts a set-up past the lesson's lines in the variation where they stop", () => {
    const past = [...BC5, 'a3', 'h5'];
    const found = guideOf(INITIAL_FEN, uciLine(...past), [
      { uci: uci(...past, 'Nc3'), share: 0.6, cost: 0.1 },
    ]);
    const { positions } = sourceWalk(STAFFORD, found);
    const { variation } = STAFFORD.positions[keyAfter(...BC5)];
    expect(positions[keyAfter(...BC5, 'a3')]).toEqual(expect.objectContaining({ variation }));
    expect(positions[keyAfter(...past)].moves).toEqual([
      expect.objectContaining({ share: 0.6, mistake: { cost: 0.1 } }),
    ]);
  });

  it('puts a gap in the lesson on the route in the variation before it, not after', () => {
    // Without its entry after 5.d3, the Stafford goes from its own variation to 5.d3's after 5...Bc5.
    const gap = keyAfter(...BC5.slice(0, -1));
    const { [gap]: _, ...positions } = STAFFORD.positions;
    const lesson: Lesson = { ...STAFFORD, positions };
    const found = guideOf(INITIAL_FEN, uciLine(...BC5, 'a3'), []);
    const walk = sourceWalk(lesson, found);
    expect(walk.positions[gap].variation).toBe(STAFFORD.positions[keyAfter(...START)].variation);
    expect(walk.positions[keyAfter(...BC5, 'a3')].variation).toBe(
      STAFFORD.positions[keyAfter(...BC5)].variation,
    );
  });
});

const guideMoveAt = (...sans: string[]) =>
  STAFFORD.positions[keyAfter(...sans.slice(0, -1))].moves.find(
    (move) => move.uci === uci(...sans),
  )!;
