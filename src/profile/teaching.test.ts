import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { type Color, COLORS, lastStep } from '@/game/replay';
import { groupBy } from '@/group';
import { bookMovesAt, gameGuides, neededGuides } from '@/lesson/guides';
import { readShippedLesson, readShippedShared, shippedIds, uciLine } from '@/lesson/lesson.fixture';
import { bookLabel } from '@/lesson/select';
import { getTaughtMoves, LESSON_INDEX, LESSONS, SHARED } from '@/resources/lesson';
import { judgingGuides } from '@/review/theory';

import { repeatedMoves } from './lookOut';
import type { ProfileGame } from './profile';
import { game } from './profile.fixture';
import { suggestion, teachersOf } from './teaching';

// The shipped files are handed over read already.
jest.mock('@/resources/lessonData', () => ({ lessonData: async (file: unknown) => file }));

beforeEach(() => {
  for (const side of COLORS)
    jest.spyOn(SHARED, side).mockResolvedValue({ default: readShippedShared(side) });
  for (const id of ['scandinavian', 'italian', 'stafford', 'kings-indian', 'anti-london'] as const)
    jest.spyOn(LESSONS, id).mockResolvedValue({ default: readShippedLesson(id) });
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** Three games of `side`. */
const thrice = (side: Color, ...sans: string[]) =>
  Array.from({ length: 3 }, () => game(side, ...sans));

/** The last move of the newest of `games`, where Stockfish likes `best`, and what the shipped lessons teach there. */
async function taughtIn(best: string, games: readonly ProfileGame[]) {
  const uci = games[0].moves.at(-1)!;
  const { key } = lastStep(games[0].moves.slice(0, -1));
  const found = repeatedMoves(games).find(
    (other) => other.uci === uci && lastStep(other.line).key === key,
  )!;
  const move = { ...found, best };
  const there = teachersOf(LESSON_INDEX, move);
  expect(there.key).toBe(key);
  for (const from of there.teachers) {
    const taught = (await getTaughtMoves(from))[key];
    if (taught) return { move, taught, ...suggestion(LESSON_INDEX, move, taught) };
  }
  throw new Error('No lesson has the position');
}

/** The moves the review of a suggestion takes for right in place of theirs. */
function credited({ move, line, lesson }: Awaited<ReturnType<typeof taughtIn>>) {
  const path = judgingGuides(LESSON_INDEX, move.side, lesson, [...line, move.uci]);
  const { lessons, shared } = neededGuides(path);
  return bookMovesAt(
    gameGuides(
      LESSON_INDEX,
      path,
      lessons.map(readShippedLesson),
      shared ? readShippedShared(move.side) : undefined,
    ),
    line.length,
  );
}

it.each(COLORS)(
  "reads of %s's shared file all its lessons teach where several have moves",
  async (side) => {
    const having = groupBy(
      shippedIds
        .map(readShippedLesson)
        .flatMap(({ id, side: taughtTo, positions }) =>
          Object.entries(positions).flatMap(([key, { moves }]) =>
            taughtTo === side && moves.length ? [{ id, key, moves }] : [],
          ),
        ),
      ({ key }) => key,
    );
    const expected = [...having.values()]
      .filter((entries) => entries.length > 1)
      .flat()
      .flatMap(({ id, key, moves }) => moves.filter(bookLabel).map(({ uci }) => [key, uci, id]));
    const taught = Object.entries(await getTaughtMoves(side)).flatMap(([key, moves]) =>
      Object.entries(moves).flatMap(([uci, ids]) => ids.map((id) => [key, uci, id])),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(taught.sort()).toEqual(expected.sort());
  },
);

it('finds the lesson of a position by the table of guides, though no order of theirs leads to it', async () => {
  // The Scandinavian after 4.exd5, where it recaptures; from 1.c4 the game is in no guide.
  const line = ['c4', 'd5', 'd4', 'Nf6', 'e4', 'c6', 'exd5'];
  const { taught } = await taughtIn('g7g6', thrice('black', ...line, 'cxd5'));
  expect(taught).toHaveProperty('c6d5');
  expect(await taughtIn('b8d7', thrice('black', ...line, 'g6'))).toMatchObject({
    instead: 'c6d5',
    lesson: 'scandinavian',
  });
});

it('suggests a move the review it opens takes for right', async () => {
  // From the Bishop's System, which has 5.Ng5 there, into the Italian, which castles.
  const line = ['e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'f5', 'd3', 'Nf6', 'a3'];
  const found = await taughtIn('b1c3', thrice('white', ...line));
  expect(found.taught).toHaveProperty('f3g5');
  expect(found).toMatchObject({ instead: 'e1g1', lesson: 'italian' });
  expect(credited(found).has('e1g1')).toBe(true);
});

it('suggests a lesson move though theirs goes into another opening', async () => {
  // 1.d4 Nf6 2.Nf3 is the King's Indian, which plays 2...g6; 2...d5 is the Anti-London's.
  const found = await taughtIn('e7e6', thrice('black', 'd4', 'Nf6', 'Nf3', 'd5'));
  expect(found).toMatchObject({ instead: 'g7g6', lesson: 'anti-london' });
  expect(credited(found).has('g7g6')).toBe(true);
});

it('shows an older order of moves where the review of the newest takes no lesson move for right', async () => {
  // The Stafford Gambit after 5.d3, where it plays 5...Bc5, and a longer way there that leaves it at 3...Ng8.
  const short = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3'];
  const long = 'e4 e5 Nf3 Nf6 Ng1 Ng8 d3 Nf6 Nf3 Nc6 Nxe5 Ng8 Nxc6 dxc6 Be2 Nf6 Bf1'.split(' ');
  const newer = game('black', ...long, 'Ng8');
  const older = thrice('black', ...short, 'Ng8');
  for (const games of [
    [newer, ...older],
    [...older, newer],
  ]) {
    const found = await taughtIn('f8e7', games);
    expect(found).toMatchObject({ line: uciLine(...short), instead: 'f8c5' });
    expect(credited(found).has('f8c5')).toBe(true);
  }
});
