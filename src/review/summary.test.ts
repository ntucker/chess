import { describe, expect, it } from '@jest/globals';

import { replay } from '@/game/replay';
import { uciLine } from '@/lesson/lesson.fixture';

import { failedMove, judgedMove } from './review.fixture';
import { summaryHeadline } from './summary';

// Fool's mate: 1.f3 e5 2.g4 Qh4#, Black mating.
const MATE = replay(uciLine('f3', 'e5', 'g4', 'Qh4#'));
const moves = MATE.slice(1).map((_, ply) => judgedMove(ply, 'best'));

describe('summaryHeadline', () => {
  it('gives the verdict over how the game ended for the learner, and its moments', () => {
    expect(
      summaryHeadline({ plies: MATE, moves, moments: [2, 4], accuracy: 92, learner: 'black' }),
    ).toEqual({
      title: 'Standing ovation.',
      titleTip: 'Your accuracy: 92 of 100.',
      detail: 'You won in 2 moves. 2 moments to replay.',
    });
    expect(
      summaryHeadline({ plies: MATE, moves, moments: [], accuracy: 58, learner: 'white' }),
    ).toEqual({
      title: 'A rough night.',
      titleTip: 'Your accuracy: 58 of 100.',
      detail: 'You lost in 2 moves. No moments to replay.',
    });
  });

  it('scores a game reviewed before it ended as resigned by the side to move', () => {
    // After 1.f3 e5 2.g4, Black to move resigns.
    const plies = MATE.slice(0, 4);
    const input = { plies, moves: moves.slice(0, 3), moments: [], accuracy: undefined };
    expect(summaryHeadline({ ...input, learner: 'white' }).detail).toBe(
      'You won by resignation in 2 moves. No moments to replay.',
    );
    expect(summaryHeadline({ ...input, learner: 'black' }).detail).toBe(
      'You lost by resignation in 2 moves. No moments to replay.',
    );
  });

  it('says how a game played elsewhere ended there, which its board does not show', () => {
    const plies = MATE.slice(0, 4);
    const input = { plies, moves: moves.slice(0, 3), moments: [], accuracy: undefined };
    expect(summaryHeadline({ ...input, learner: 'black', ended: '1/2-1/2' }).detail).toBe(
      'Drawn in 2 moves. No moments to replay.',
    );
    expect(summaryHeadline({ ...input, learner: 'black', ended: '0-1' }).detail).toBe(
      'You won in 2 moves. No moments to replay.',
    );
    expect(summaryHeadline({ ...input, learner: 'black', ended: '1-0' }).detail).toBe(
      'You lost in 2 moves. No moments to replay.',
    );
    // The board's own ending wins: a mate is a mate.
    expect(
      summaryHeadline({
        plies: MATE,
        moves,
        moments: [],
        accuracy: undefined,
        learner: 'black',
        ended: '1-0',
      }).detail,
    ).toBe('You won in 2 moves. No moments to replay.');
  });

  it('counts the moves that could not be checked, after how the game ended', () => {
    const plies = MATE.slice(0, 4);
    expect(
      summaryHeadline({
        plies,
        moves: [judgedMove(0, 'best'), failedMove(1), judgedMove(2, 'good')],
        moments: [1],
        accuracy: undefined,
        learner: 'white',
      }),
    ).toEqual({
      title: 'The reviews are in.',
      detail: "You won by resignation in 2 moves. 1 moment to replay. 1 move couldn't be checked.",
    });
  });

  it('gives no verdict on too few judged moves, and says why in a tooltip', () => {
    expect(
      summaryHeadline({ plies: MATE, moves, moments: [], accuracy: 'brief', learner: 'black' }),
    ).toEqual({
      title: 'A brief appearance.',
      titleTip: 'No verdict or accuracy: fewer than 8 of your moves were judged, too few to count.',
      detail: 'You won in 2 moves.',
    });
  });
});
