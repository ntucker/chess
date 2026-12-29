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

  it("holds each guide's entry where several have moves or the opening is picked, as in its lesson", () => {
    expect(Object.keys(shared)).toEqual(['italian', 'bishop']);
    const picking = [keyAfter(), keyAfter('e4'), keyAfter('e4', 'e5')];
    for (const { id, positions, variations, popularity } of [italian, bishop]) {
      expect(shared[id]).toMatchObject({ variations, popularity });
      expect(shared[id].positions).toEqual(
        Object.fromEntries([...picking, met, past].map((key) => [key, positions[key]])),
      );
    }
  });

  it('holds the entry where the opening is picked and only one guide has moves', () => {
    // 2...d6 or, past where the first's line ends after 2...Nc6, 3.Bc4 picks one.
    const first = guideLesson(
      'first',
      'white',
      ['e4', 'e5', 'Nf3', 'Nc6'],
      ['e4', 'e5', 'Nf3', 'd6', 'Bc4'],
    );
    const second = guideLesson('second', 'white', ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
    const index = lessonIndex([first, second]);
    const picking = keyAfter('e4', 'e5', 'Nf3', 'Nc6');
    const { first: ending, second: going } = sharedGuides([first, second], index, 'white');
    expect(going.positions[picking]).toEqual(second.positions[picking]);
    expect(ending.positions).not.toHaveProperty([picking]);
    expect(index.first.guide.ends).toContain(positionHash(picking));
  });

  it('says what is past each move there: its variation and the line ends a clean run reaches', () => {
    // In order of hash, so the file changes only where one does.
    const ends = [end('Bc5', 'c3', 'Nf6', 'd3'), end('Bc5', 'c3', 'd6', 'd4')].sort();
    expect(shared.italian.past[met]).toEqual({
      [uci(...MET, 'Bc5')]: { variation: 'italian', lineEnds: ends },
      [uci(...MET, 'Nf6')]: { variation: 'two-knights', lineEnds: [end('Nf6', 'd3')] },
    });
  });

  it('leaves out the line ends past a move no clean run plays', () => {
    expect(shared.italian.past[past]).toEqual({
      [uci(...MET, 'Nf6', 'd3')]: { variation: 'two-knights', lineEnds: [end('Nf6', 'd3')] },
    });
    expect(shared.bishop.past[past]).toEqual({
      [uci(...MET, 'Nf6', 'O-O')]: { variation: 'bishop' },
    });
  });

  it('has an empty list of line ends past a clean-run move that no book move follows', () => {
    // The opponent may play the Bishop's 3...Nf6, but its 4.O-O is no book move.
    expect(shared.bishop.past[met]).toEqual({
      [uci(...MET, 'Nf6')]: { variation: 'bishop', lineEnds: [] },
    });
  });

  it('leaves out the line ends where the opening is picked, which the index has', () => {
    expect(shared.italian.past[keyAfter('e4', 'e5')]).toEqual({
      [uci('e4', 'e5', 'Nf3')]: { variation: 'italian' },
    });
  });

  it('keeps the moves with a drawn note into one of them from a position only that guide has', () => {
    const before = keyAfter('e4', 'e5', 'Bc4', 'Nc6');
    expect(shared.bishop.leadIns).toEqual({ [before]: bishop.positions[before].moves });
    // Its 3.Bc4 gets there too, with a note that draws nothing.
    expect(shared.italian.leadIns).toEqual({});
  });
});
