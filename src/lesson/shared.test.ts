import { describe, expect, it } from '@jest/globals';

import { positionHash } from '@/progress/progress';

import type { Lesson, Note } from './lesson';
import { keyAfter, uci, withMoves } from './lesson.fixture';
import { lessonIndex } from './openings';
import { guideLesson, withVariation } from './openings.fixture';
import { sharedGuides } from './shared';

const DRAWN: Note = {
  text: 'White wants d3.',
  ideas: [{ type: 'plan', side: 'white', routes: [{ from: 'd2', to: 'd3' }] }],
};
const TOLD: Note = { text: 'White wants d3.' };

/** `lesson` with `note` on the last move of each of `lines`. */
const noted = (lesson: Lesson, note: Note, ...lines: string[][]) =>
  lines.reduce(
    (before, sans) =>
      withMoves(before, keyAfter(...sans.slice(0, -1)), (moves) =>
        moves.map((move) => (move.uci === uci(...sans) ? { ...move, notes: [note] } : move)),
      ),
    lesson,
  );

describe('sharedGuides', () => {
  // Both guides have 1.e4 e5 2.Nf3 Nc6 3.Bc4, the Bishop's by 2.Bc4 Nc6 3.Nf3.
  const MET = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'];
  const italian = noted(
    withVariation(
      guideLesson(
        'italian',
        'white',
        [...MET, 'Bc5', 'c3', 'd6', 'd4'],
        [...MET, 'Bc5', 'c3', 'Nf6', 'd3'],
        [...MET, 'Nf6', 'd3'],
      ),
      'two-knights',
      'Two Knights Defense',
      [...MET, 'Nf6'],
    ),
    TOLD,
    MET,
  );
  // Its 4.O-O is no book move.
  const bishop = noted(
    withMoves(
      guideLesson('bishop', 'white', ['e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Nf6', 'O-O']),
      keyAfter(...MET, 'Nf6'),
      (moves) => moves.map(({ uci }) => ({ uci })),
    ),
    DRAWN,
    ['e4', 'e5'],
    ['e4', 'e5', 'Bc4', 'Nc6'],
    ['e4', 'e5', 'Bc4', 'Nc6', 'Nf3'],
  );
  const caro = guideLesson('caro', 'black', ['e4', 'c6']);
  const lessons = [italian, bishop, caro];
  const shared = sharedGuides(lessons, lessonIndex(lessons), 'white');
  const met = keyAfter(...MET);
  const past = keyAfter(...MET, 'Nf6');
  const end = (...sans: string[]) => positionHash(keyAfter(...MET, ...sans));

  it("holds each guide's entry where several have moves, as in its lesson", () => {
    expect(Object.keys(shared)).toEqual(['italian', 'bishop']);
    for (const { id, positions, variations, popularity } of [italian, bishop]) {
      expect(shared[id]).toMatchObject({ variations, popularity });
      for (const key of [keyAfter(), keyAfter('e4'), keyAfter('e4', 'e5'), met, past])
        expect(shared[id].positions[key]).toEqual(positions[key]);
    }
  });

  it('holds what a row reads of the position after its move, and nothing past that', () => {
    const bc5 = keyAfter(...MET, 'Bc5');
    expect(shared.italian.positions[bc5]).toEqual({
      variation: 'italian',
      moves: [{ uci: uci(...MET, 'Bc5', 'c3'), book: true }],
    });
    expect(shared.italian.positions).not.toHaveProperty([keyAfter(...MET, 'Bc5', 'c3')]);
  });

  it('says which line ends a clean run reaches past each move', () => {
    // In order of hash, so the file changes only where one does.
    const ends = [end('Bc5', 'c3', 'Nf6', 'd3'), end('Bc5', 'c3', 'd6', 'd4')].sort();
    expect(shared.italian.lineEnds[met]).toEqual({
      [uci(...MET, 'Bc5')]: ends,
      [uci(...MET, 'Nf6')]: [end('Nf6', 'd3')],
    });
  });

  it('leaves out the line ends past a move no clean run plays', () => {
    expect(shared.italian.lineEnds[past]).toEqual({
      [uci(...MET, 'Nf6', 'd3')]: [end('Nf6', 'd3')],
    });
    expect(shared.bishop.lineEnds[past]).toEqual({});
  });

  it('has an empty list of line ends past a clean-run move that no book move follows', () => {
    // The opponent may play the Bishop's 3...Nf6, but its 4.O-O is no book move.
    expect(shared.bishop.lineEnds[met]).toEqual({ [uci(...MET, 'Nf6')]: [] });
  });

  it('leaves out the line ends where the opening is picked, which the index has', () => {
    expect(shared.italian.lineEnds).not.toHaveProperty([keyAfter('e4', 'e5')]);
  });

  it('keeps the moves with a drawn note into one of them from a position only that guide has', () => {
    const before = keyAfter('e4', 'e5', 'Bc4', 'Nc6');
    expect(shared.bishop.positions[before].moves).toEqual(bishop.positions[before].moves);
    // The Italian's 2...Nc6 gets there too, with a note on 3.Bc4 that draws nothing.
    expect(shared.italian.positions).not.toHaveProperty([keyAfter('e4', 'e5', 'Nf3', 'Nc6')]);
  });
});
