import { describe, expect, it } from '@jest/globals';

import type { Lesson, LessonMove, LessonPosition } from './lesson';
import { keyAfter, SAMPLE, uci, uciLine } from './lesson.fixture';
import { markedMoves, mistakeLine } from './mistakes';

const at = (moves: LessonMove[]): LessonPosition => ({ variation: 'caro-kann', moves });
const BA6 = { uci: uci('e4', 'e5', 'Ba6'), mistake: { verdict: 'losesMaterial' as const } };

/** Black's lesson 1.e4 e5, then 2.Nf3 or the marked 2.Ba6?, with `afterBa6` the guide's moves after it. */
const lesson = (afterBa6: LessonMove[], ba6: LessonMove = BA6): Lesson => ({
  ...SAMPLE,
  positions: {
    [keyAfter()]: at([{ uci: uci('e4') }]),
    [keyAfter('e4')]: at([{ uci: uci('e4', 'e5'), book: true }]),
    [keyAfter('e4', 'e5')]: at([{ uci: uci('e4', 'e5', 'Nf3') }, ba6]),
    [keyAfter('e4', 'e5', 'Ba6')]: at(afterBa6),
  },
});
const lineOf = (l: Lesson, ba6: LessonMove = BA6) => mistakeLine(l, keyAfter('e4', 'e5'), ba6);

const NXA6 = { uci: uci('e4', 'e5', 'Ba6', 'Nxa6'), games: [0, 0, 0, 0, 90] };
const BXA6 = { uci: uci('e4', 'e5', 'Ba6', 'bxa6'), games: [0, 0, 0, 0, 10] };

describe('mistakeLine', () => {
  it('ends the line before an illegal guide move, which the checker reports', () => {
    expect(lineOf(lesson([{ uci: 'e7e8', book: true }]))).toEqual([uci('e4', 'e5', 'Ba6')]);
  });

  it("follows the learner's book move where it punishes, over a more played one", () => {
    expect(lineOf(lesson([NXA6, { ...BXA6, book: true }]))).toEqual(
      uciLine('e4', 'e5', 'Ba6', 'bxa6').slice(2),
    );
  });

  it("follows the learner's first move off the book in the file's order, however often each is played", () => {
    expect(lineOf(lesson([BXA6, NXA6]))).toEqual(uciLine('e4', 'e5', 'Ba6', 'bxa6').slice(2));
  });

  it("follows the opponent's most played move", () => {
    const l = lesson([{ ...NXA6, book: true }]);
    const afterNxa6: LessonPosition = at([
      { uci: uci('e4', 'e5', 'Ba6', 'Nxa6', 'd4'), games: [0, 0, 0, 0, 10] },
      { uci: uci('e4', 'e5', 'Ba6', 'Nxa6', 'Nf3'), games: [0, 0, 0, 0, 90] },
    ]);
    const withReplies = {
      ...l,
      positions: { ...l.positions, [keyAfter('e4', 'e5', 'Ba6', 'Nxa6')]: afterNxa6 },
    };
    expect(lineOf(withReplies)).toEqual(uciLine('e4', 'e5', 'Ba6', 'Nxa6', 'Nf3').slice(2));
  });

  it('ends where the tree does', () => {
    expect(lineOf(lesson([]))).toEqual([BA6.uci]);
  });

  it('plays its stored line in place of the choice rule', () => {
    const stored = { ...BA6, mistake: { ...BA6.mistake, line: [BXA6.uci] } };
    expect(lineOf(lesson([NXA6, BXA6], stored), stored)).toEqual([BA6.uci, BXA6.uci]);
    const cut = { ...BA6, mistake: { ...BA6.mistake, line: [] } };
    expect(lineOf(lesson([NXA6], cut), cut)).toEqual([BA6.uci]);
  });

  it('ends once it comes back to a position it passed', () => {
    const nf3 = { uci: uci('e4', 'e5', 'Nf3'), mistake: { verdict: 'equal' as const } };
    const shuffle: Lesson = {
      ...SAMPLE,
      positions: {
        [keyAfter()]: at([{ uci: uci('e4') }]),
        [keyAfter('e4')]: at([{ uci: uci('e4', 'e5'), book: true }]),
        [keyAfter('e4', 'e5')]: at([nf3]),
        [keyAfter('e4', 'e5', 'Nf3')]: at([{ uci: uci('e4', 'e5', 'Nf3', 'Nf6'), book: true }]),
        [keyAfter('e4', 'e5', 'Nf3', 'Nf6')]: at([{ uci: uci('e4', 'e5', 'Nf3', 'Nf6', 'Ng1') }]),
        [keyAfter('e4', 'e5', 'Nf3', 'Nf6', 'Ng1')]: at([
          { uci: uci('e4', 'e5', 'Nf3', 'Nf6', 'Ng1', 'Ng8'), book: true },
        ]),
      },
    };
    expect(mistakeLine(shuffle, keyAfter('e4', 'e5'), nf3)).toEqual(
      uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Ng1', 'Ng8').slice(2),
    );
  });
});

describe('markedMoves', () => {
  it("lists either side's marked moves with the position each is played in, in the file's order", () => {
    const slip = { uci: uci('e4', 'e5', 'Ba6', 'Qg5'), mistake: { cost: 0.3 } };
    expect(markedMoves(lesson([NXA6, slip]))).toEqual([
      { key: keyAfter('e4', 'e5'), move: BA6 },
      { key: keyAfter('e4', 'e5', 'Ba6'), move: slip },
    ]);
  });
});
