import { describe, expect, it } from '@jest/globals';
import { parsePgn } from 'chessops/pgn';

import type { Lesson, Uci } from '@/lesson/lesson';
import { keyAfter } from '@/lesson/lesson.fixture';

import { at, testLesson } from './fixture';
import { mergeTrees, nextLearnerMove, pgnOf, reachingOpponent, walk } from './opponent';

// White books 1.e4, and 2.Nf3 against the Sicilian only.
const learner: Lesson = {
  ...testLesson({
    [keyAfter()]: at([{ uci: 'e2e4', book: true }]),
    [keyAfter('e4', 'c5')]: at([{ uci: 'g1f3', book: true }]),
  }),
  side: 'white',
};

const opponent = async (): Promise<readonly Uci[]> => ['e7e5', 'c7c5'];

describe('the opponent walk', () => {
  it('numbers the learner’s next move from any ply', () => {
    expect([0, 1, 2, 3].map((ply) => nextLearnerMove('white', ply))).toEqual([1, 2, 2, 3]);
    expect([0, 1, 2, 3].map((ply) => nextLearnerMove('black', ply))).toEqual([1, 1, 2, 2]);
  });

  it('fills the learner’s gaps and stops after their last move', async () => {
    const asked: string[][] = [];
    const { tree, learnerTurns, open } = await walk([], {
      learner,
      moves: 2,
      opponent,
      answer: async (steps) => {
        asked.push(...steps.map(({ line }) => [...line]));
        return steps.map(() => 'g1f3');
      },
    });
    expect(asked).toEqual([['e4', 'e5']]);
    expect(learnerTurns).toBe(3);
    expect(open).toEqual([]);
    expect(pgnOf(tree, { Event: 'test' })).toBe(
      '[Event "test"]\n[Result "*"]\n\n1. e4 e5 ( 1... c5 2. Nf3 ) 2. Nf3 *\n',
    );
  });

  it('lists the gaps it is not given a move for', async () => {
    const { open } = await walk(['e4'], {
      learner,
      moves: 2,
      opponent,
      answer: async (steps) => steps.map(() => undefined),
    });
    expect(open.map(({ line }) => line.join(' '))).toEqual(['e4 e5']);
  });
});

describe('an opponent by reach', () => {
  it('follows a line while enough of the games reach it', async () => {
    const { tree } = await walk(['e4'], {
      learner,
      moves: 4,
      // 2...a6 is reached by 0.5 x 0.5 of the games and 2...h6 by 0.5 x 0.3.
      opponent: reachingOpponent(
        async ({ line }) =>
          line.length === 1
            ? [
                ['e7e5', 0.5],
                ['c7c5', 0.1],
              ]
            : [
                ['a7a6', 0.5],
                ['h7h6', 0.3],
              ],
        0.2,
      ),
      answer: async (steps) => steps.map(({ line }) => (line.length === 2 ? 'g1f3' : 'b1c3')),
    });
    expect(pgnOf(tree, { Event: 'test' })).toContain('1. e4 e5 2. Nf3 a6 3. Nc3 *');
  });
});

describe('merging trees', () => {
  it('keeps both trees’ moves, the first tree’s first', () => {
    const [ours, theirs] = ['1. e4 e5 2. Nf3 *', '1. e4 c5 ( 1... e5 2. Bc4 ) 2. Nf3 *'].map(
      (text) => parsePgn(text)[0].moves,
    );
    mergeTrees(ours, theirs);
    expect(pgnOf(ours, {})).toBe(
      '[Result "*"]\n\n1. e4 e5 ( 1... c5 2. Nf3 ) 2. Nf3 ( 2. Bc4 ) *\n',
    );
  });
});
