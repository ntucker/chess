import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { type Color, COLORS, lastStep } from '@/game/replay';
import { readShippedLesson, readShippedShared, uciLine } from '@/lesson/lesson.fixture';
import { guideAt } from '@/lesson/openings';
import { bookMovesAt } from '@/lesson/select';
import { getTaughtMoves, LESSON_INDEX, LESSONS, SHARED } from '@/resources/lesson';
import { judgingGuides } from '@/review/theory';

import { repeatedMoves } from './lookOut';
import { game } from './profile.fixture';
import { suggestion, teachersOf } from './teaching';

// The shipped files are handed over read already.
jest.mock('@/resources/lessonData', () => ({ lessonData: async (file: unknown) => file }));

beforeEach(() => {
  for (const side of COLORS)
    jest.spyOn(SHARED, side).mockResolvedValue({ default: readShippedShared(side) });
  for (const id of ['scandinavian', 'italian'] as const)
    jest.spyOn(LESSONS, id).mockResolvedValue({ default: readShippedLesson(id) });
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** The last move of `side`'s three games of `sans`, where Stockfish likes `best`, and what the shipped lessons teach there. */
async function taughtIn(side: Color, best: string, ...sans: string[]) {
  const played = uciLine(...sans);
  const repeated = repeatedMoves(Array.from({ length: 3 }, () => game(side, ...sans)));
  const move = { ...repeated.find((other) => other.played.length === played.length)!, best };
  const { key } = lastStep(move.line);
  for (const from of teachersOf(LESSON_INDEX, move)) {
    const taught = (await getTaughtMoves(from))[key];
    if (taught) return { key, played, taught, ...suggestion(LESSON_INDEX, move, taught) };
  }
  throw new Error('No lesson has the position');
}

it('finds the lesson of a position by the table of guides, though no order of theirs leads to it', async () => {
  // The Scandinavian after 4.exd5, where it recaptures; from 1.c4 the game is in no guide.
  const line = ['c4', 'd5', 'd4', 'Nf6', 'e4', 'c6', 'exd5'];
  expect((await taughtIn('black', 'g7g6', ...line, 'cxd5')).taught).toHaveProperty('c6d5');
  expect(await taughtIn('black', 'b8d7', ...line, 'g6')).toMatchObject({
    instead: 'c6d5',
    lesson: 'scandinavian',
  });
});

it('suggests a move the review it opens takes for right', async () => {
  // From the Bishop's System, which has 5.Ng5 there, into the Italian, which castles.
  const line = ['e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'f5', 'd3', 'Nf6', 'a3'];
  const { key, played, taught, instead, lesson } = await taughtIn('white', 'b1c3', ...line);
  expect(taught).toHaveProperty('f3g5');
  expect({ instead, lesson }).toEqual({ instead: 'e1g1', lesson: 'italian' });
  const guides = judgingGuides(LESSON_INDEX, 'white', lesson, played);
  const { id } = guideAt(guides, played.length - 1)!;
  expect(bookMovesAt(readShippedLesson(id), key).has(instead)).toBe(true);
});
