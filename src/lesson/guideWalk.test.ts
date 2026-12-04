import { describe, expect, it } from '@jest/globals';

import { positionHash } from '@/progress/progress';

import { linePlace, walkClean } from './cleanRun';
import { guideWalk, countedBranches } from './guideWalk';
import type { Lesson, SetupNode } from './lesson';
import { keyAfter, readShippedLesson, uci, uciLine } from './lesson.fixture';
import { guideMarks, steering } from './marks';
import { BC5 } from './opportunityGuide.fixture';
import { opportunityGuide } from './opportunityGuide';
import { bookMoves, candidates } from './select';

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

  it('goes on past a book move where a stored line does: 6.Be2 h5 7.O-O', () => {
    const at = keyAfter(...BC5);
    const be2 = [...BC5, 'Be2'];
    const line: SetupNode = {
      moves: [
        {
          uci: uci(...be2),
          then: {
            moves: [
              { uci: uci(...be2, 'Ng4') },
              { uci: uci(...be2, 'h5'), then: { moves: [{ uci: uci(...be2, 'h5', 'O-O') }] } },
            ],
          },
        },
      ],
    };
    const { setup } = STAFFORD.positions[at];
    const lesson: Lesson = {
      ...STAFFORD,
      positions: {
        ...STAFFORD.positions,
        [at]: { ...STAFFORD.positions[at], setup: { ...setup!, lines: line } },
      },
    };
    const walk = guideWalk(lesson, GUIDE);
    expect(linePlace(walk, keyAfter(...be2, 'h5'))).toBe('inside');
    expect(linePlace(walk, keyAfter(...be2, 'h5', 'O-O'))).toBe('end');
  });

  it("takes no counts at a line's end, where another line may go on with its own", () => {
    const at = keyAfter(...BC5);
    const end = [...BC5, 'h3', 'Nxe4'];
    const line: SetupNode = {
      moves: [
        {
          uci: uci(...BC5, 'h3'),
          then: { moves: [{ uci: uci(...end), then: { games: [3], moves: [] } }] },
        },
      ],
    };
    const { setup } = STAFFORD.positions[at];
    const lesson: Lesson = {
      ...STAFFORD,
      positions: {
        ...STAFFORD.positions,
        [at]: { ...STAFFORD.positions[at], setup: { ...setup!, lines: line } },
      },
    };
    const ended = guideWalk(lesson, GUIDE).positions[keyAfter(...end)];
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
