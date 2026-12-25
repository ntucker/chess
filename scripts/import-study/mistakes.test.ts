import { describe, expect, it } from '@jest/globals';

import type { LessonMove } from '@/lesson/lesson';
import { keyAfter, uci, uciLine } from '@/lesson/lesson.fixture';

import { at, testLesson } from './fixture';
import {
  buildKeepingMarks,
  markIds,
  markMistakes,
  settleMistakes,
  type StudyIdea,
} from './mistakes';

/**
 * Black's lesson 1.e4 e5 2.Nf3, whose note on 1...e5 draws the trap 2.Ba6? bxa6,
 * with `afterBa6` the guide's moves after 2.Ba6, if it has any.
 */
const withTrap = (afterBa6?: LessonMove<StudyIdea>[]) =>
  testLesson<StudyIdea>({
    [keyAfter()]: at([{ uci: uci('e4') }]),
    [keyAfter('e4')]: at([
      {
        uci: uci('e4', 'e5'),
        book: true,
        notes: [
          {
            text: 'If 2.Ba6?, bxa6 wins the bishop.',
            ideas: [
              {
                type: 'trap',
                moves: [uci('e4', 'e5', 'Ba6'), uci('e4', 'e5', 'Ba6', 'bxa6')],
                verdict: 'losesMaterial',
              },
            ],
          },
        ],
      },
    ]),
    [keyAfter('e4', 'e5')]: at([{ uci: uci('e4', 'e5', 'Nf3') }]),
    ...(afterBa6 && { [keyAfter('e4', 'e5', 'Ba6')]: at(afterBa6) }),
  });

const movesAfterBa6 = (afterBa6?: LessonMove<StudyIdea>[]) =>
  markMistakes(withTrap(afterBa6)).lesson.positions[keyAfter('e4', 'e5', 'Ba6')].moves;

describe('markMistakes', () => {
  it("marks a trap's first move, and points its note at the mark", () => {
    const { lesson, traps } = markMistakes(withTrap());
    expect(lesson.positions[keyAfter('e4', 'e5')].moves).toEqual([
      { uci: uci('e4', 'e5', 'Nf3') },
      {
        uci: uci('e4', 'e5', 'Ba6'),
        mistake: { verdict: 'losesMaterial', line: [uci('e4', 'e5', 'Ba6', 'bxa6')] },
      },
    ]);
    expect(lesson.positions[keyAfter('e4')].moves[0].notes).toEqual([
      {
        text: 'If 2.Ba6?, bxa6 wins the bishop.',
        ideas: [{ type: 'mistake', move: uci('e4', 'e5', 'Ba6') }],
      },
    ]);
    expect(traps).toHaveLength(1);
  });

  it("writes the learner's punishing move as a book move", () => {
    expect(movesAfterBa6()).toEqual([{ uci: uci('e4', 'e5', 'Ba6', 'bxa6'), book: true }]);
  });

  it('books the punishing move where the guide has it beside other moves, none of them book', () => {
    expect(
      movesAfterBa6([
        { uci: uci('e4', 'e5', 'Ba6', 'Nxa6') },
        { uci: uci('e4', 'e5', 'Ba6', 'bxa6') },
      ]),
    ).toEqual([
      { uci: uci('e4', 'e5', 'Ba6', 'Nxa6') },
      { uci: uci('e4', 'e5', 'Ba6', 'bxa6'), book: true },
    ]);
    expect(movesAfterBa6([{ uci: uci('e4', 'e5', 'Ba6', 'Nxa6') }])).toEqual([
      { uci: uci('e4', 'e5', 'Ba6', 'Nxa6') },
      { uci: uci('e4', 'e5', 'Ba6', 'bxa6'), book: true },
    ]);
  });

  it('adds the punishing move as an ordinary one where the guide books another', () => {
    const guide = [{ uci: uci('e4', 'e5', 'Ba6', 'Nxa6'), book: true }];
    expect(movesAfterBa6(guide)).toEqual([...guide, { uci: uci('e4', 'e5', 'Ba6', 'bxa6') }]);
  });

  it("writes no moves for a trap whose mark it isn't keeping, and drops the note naming it", () => {
    const lesson = withTrap();
    const { lesson: marked, traps } = markMistakes(lesson, new Set());
    expect(marked.positions).toEqual({
      ...lesson.positions,
      [keyAfter('e4')]: at([{ uci: uci('e4', 'e5'), book: true }]),
    });
    expect(traps).toHaveLength(1);
  });

  it('writes the moves of only the first of two traps with one first move', () => {
    const lesson = withTrap();
    const note = lesson.positions[keyAfter('e4')].moves[0].notes![0];
    const second: StudyIdea = {
      type: 'trap',
      moves: [uci('e4', 'e5', 'Ba6'), uci('e4', 'e5', 'Ba6', 'Nxa6')],
      verdict: 'losesMaterial',
    };
    const twice = testLesson<StudyIdea>({
      ...lesson.positions,
      [keyAfter('e4')]: at([
        { uci: uci('e4', 'e5'), book: true, notes: [{ ...note, ideas: [...note.ideas!, second] }] },
      ]),
    });
    const { lesson: marked, traps } = markMistakes(twice);
    expect(marked.positions[keyAfter('e4', 'e5', 'Ba6')].moves).toEqual([
      { uci: uci('e4', 'e5', 'Ba6', 'bxa6'), book: true },
    ]);
    expect(marked.positions[keyAfter('e4')].moves[0].notes![0].ideas).toEqual([
      { type: 'mistake', move: uci('e4', 'e5', 'Ba6') },
    ]);
    expect(traps).toHaveLength(2);
  });

  it("writes the position's trap, not its incoming move's, where both start with one move", () => {
    const lesson = withTrap();
    const twice = testLesson<StudyIdea>({
      ...lesson.positions,
      [keyAfter('e4', 'e5')]: {
        ...lesson.positions[keyAfter('e4', 'e5')],
        notes: [
          {
            text: 'If 2.Ba6?, Nxa6 wins the bishop.',
            ideas: [
              {
                type: 'trap',
                moves: [uci('e4', 'e5', 'Ba6'), uci('e4', 'e5', 'Ba6', 'Nxa6')],
                verdict: 'losesMaterial',
              },
            ],
          },
        ],
      },
    });
    const { lesson: marked, traps } = markMistakes(twice);
    expect(marked.positions[keyAfter('e4', 'e5', 'Ba6')].moves).toEqual([
      { uci: uci('e4', 'e5', 'Ba6', 'Nxa6'), book: true },
    ]);
    expect(traps).toHaveLength(2);
  });

  it("puts new positions of a move's trap in the variation the move is played from", () => {
    const lesson = withTrap();
    const [from, to] = [keyAfter('e4'), keyAfter('e4', 'e5')];
    const { positions } = markMistakes({
      ...lesson,
      variations: { ...lesson.variations, from: { name: 'From' }, to: { name: 'To' } },
      positions: {
        ...lesson.positions,
        [from]: { ...lesson.positions[from], variation: 'from' },
        [to]: { ...lesson.positions[to], variation: 'to' },
      },
    }).lesson;
    expect(positions[keyAfter('e4', 'e5', 'Ba6')].variation).toBe('from');
  });
});

describe('settleMistakes', () => {
  it("lists a trap whose mark went with the board of its mistake, from the lesson's start", () => {
    const { lesson, traps } = markMistakes(withTrap(), new Set());
    const [trap] = settleMistakes(lesson, traps).unmarked;
    expect(trap).toMatchObject({ line: '1.e4 e5', study: '2.Ba6 bxa6' });
    expect(trap.board).toEqual({ moves: [...uciLine('e4', 'e5', 'Ba6', 'bxa6')], ply: 3 });
  });

  it('lists a trap no line of the lesson reaches without a board', () => {
    const { lesson, traps } = markMistakes(withTrap(), new Set());
    const elsewhere = {
      ...traps[0],
      at: keyAfter('d4', 'd5'),
      moves: [uci('d4', 'd5', 'Bf4')],
    };
    const [trap] = settleMistakes(lesson, [elsewhere]).unmarked;
    expect(trap.line).toBe('');
    expect(trap.board).toBeUndefined();
  });
});

describe('buildKeepingMarks', () => {
  const lesson = markMistakes(withTrap()).lesson;
  const mark = [...markIds(lesson)][0];

  it('builds once when every mark it wrote survives', async () => {
    const asked: (ReadonlySet<string> | undefined)[] = [];
    await buildKeepingMarks(async (keep) => {
      asked.push(keep);
      return { lesson, tried: new Set([mark]) };
    });
    expect(asked).toEqual([undefined]);
  });

  it('builds again keeping only the survivors, until none goes', async () => {
    const unmarked = markMistakes(withTrap(), new Set()).lesson;
    const asked: (ReadonlySet<string> | undefined)[] = [];
    const built = await buildKeepingMarks(async (keep) => {
      asked.push(keep);
      // The first build writes the mark and then loses it; the second writes none.
      return keep
        ? { lesson: unmarked, tried: keep }
        : { lesson: unmarked, tried: new Set([mark]) };
    });
    expect(asked).toEqual([undefined, new Set()]);
    expect(built.lesson).toBe(unmarked);
  });
});
