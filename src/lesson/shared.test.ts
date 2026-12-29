import { describe, expect, it } from '@jest/globals';

import { positionHash } from '@/progress/progress';
import { LESSON_INDEX } from '@/resources/lesson';

import type { Lesson, Note } from './lesson';
import { keyAfter, readShippedLesson, readShippedShared, uci, withMoves } from './lesson.fixture';
import { lessonIndex } from './openings';
import { guideLesson } from './openings.fixture';
import { sharedGuides } from './shared';

const PLAN: Note = {
  text: 'White wants d3.',
  ideas: [{ type: 'plan', side: 'white', routes: [{ from: 'd2', to: 'd3' }] }],
};

/** `lesson` with `PLAN` on the last move of `sans`. */
const noted = (lesson: Lesson, ...sans: string[]) =>
  withMoves(lesson, keyAfter(...sans.slice(0, -1)), (moves) =>
    moves.map((move) => (move.uci === uci(...sans) ? { ...move, notes: [PLAN] } : move)),
  );

describe('sharedGuides', () => {
  // Both guides have 1.e4 e5 2.Nf3 Nc6 3.Bc4, the Bishop's by 2.Bc4 Nc6 3.Nf3.
  const MET = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'];
  const italian = guideLesson(
    'italian',
    'white',
    [...MET, 'Bc5', 'c3', 'Nf6', 'd3'],
    [...MET, 'Nf6', 'd3'],
  );
  const bishop = noted(
    guideLesson('bishop', 'white', ['e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Be7', 'O-O']),
    ...['e4', 'e5', 'Bc4', 'Nc6', 'Nf3'],
  );
  const caro = guideLesson('caro', 'black', ['e4', 'c6']);
  const lessons = [italian, bishop, caro];
  const shared = sharedGuides(lessons, lessonIndex(lessons), 'white');
  const met = keyAfter(...MET);

  it("holds each guide's entry where several have moves or the opening is picked, as in its lesson", () => {
    expect(Object.keys(shared)).toEqual(['italian', 'bishop']);
    const picking = [keyAfter(), keyAfter('e4'), keyAfter('e4', 'e5')];
    for (const { id, positions } of [italian, bishop]) {
      expect(shared[id].positions).toEqual(
        Object.fromEntries([...picking, met].map((key) => [key, positions[key]])),
      );
    }
  });

  it('lists the line ends a clean run reaches past each move there', () => {
    const { lineEnds } = shared.italian;
    const end = (...sans: string[]) => positionHash(keyAfter(...MET, ...sans));
    expect(lineEnds[met]).toEqual({
      [uci(...MET, 'Bc5')]: [end('Bc5', 'c3', 'Nf6', 'd3')],
      [uci(...MET, 'Nf6')]: [end('Nf6', 'd3')],
    });
    expect(lineEnds[keyAfter('e4', 'e5')][uci('e4', 'e5', 'Nf3')]).toHaveLength(2);
  });

  it('keeps a drawn note on a move into one, with the position only that guide has before it', () => {
    const before = keyAfter('e4', 'e5', 'Bc4', 'Nc6');
    expect(shared.bishop.leadIns).toEqual({ [before]: bishop.positions[before].moves });
    expect(shared.italian.leadIns).toEqual({});
  });
});

describe('the shipped shared files', () => {
  const lessons = Object.keys(LESSON_INDEX).map(readShippedLesson);

  it.each(['white', 'black'] as const)("%s's says what its lesson files do", (side) => {
    expect(readShippedShared(side)).toEqual(sharedGuides(lessons, LESSON_INDEX, side));
  });
});
