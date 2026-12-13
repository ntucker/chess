import { describe, expect, it } from '@jest/globals';

import { ADVANCE, keyAfter, SAMPLE, uci } from './lesson.fixture';
import type { BoardNote } from './mistakes';
import { namedMoves, nextMoves } from './named';

describe('namedMoves', () => {
  const after = keyAfter(...ADVANCE);
  const names = (note: BoardNote) => [...namedMoves(SAMPLE, { note, after })].sort();

  it('takes the moves its text names, as the idea card places them', () => {
    expect(names({ text: 'Strike with ...c5 now.' })).toEqual([uci(...ADVANCE, 'c5')]);
    // A square is no move.
    expect(names({ text: 'The d4 pawn is the base.' })).toEqual([]);
  });

  it('takes the moves its ideas play, threaten, plan in one move or break with', () => {
    const note: BoardNote = {
      text: 'Ideas.',
      ideas: [
        { type: 'line', moves: ['c8f5', 'g1f3'], verdict: 'equal' },
        { type: 'threat', side: 'white', move: 'f1d3', answer: 'c8g6' },
        {
          type: 'plan',
          side: 'black',
          routes: [
            { from: 'e7', to: 'e6' },
            { from: 'b8', to: 'f5', moves: 3 },
          ],
        },
        { type: 'structure', side: 'black', features: [{ kind: 'pawnBreak', move: 'c6c5' }] },
      ],
    };
    expect(names(note)).toEqual(['c6c5', 'c8f5', 'c8g6', 'e7e6', 'f1d3', 'g1f3']);
  });
});

describe('nextMoves', () => {
  it("is the learner's book moves on their turn", () => {
    expect([...nextMoves(SAMPLE, keyAfter(...ADVANCE))].sort()).toEqual(['c6c5', 'c8f5']);
  });

  it("is the learner's book moves after each of the other side's guide moves on its turn", () => {
    expect([...nextMoves(SAMPLE, keyAfter(...ADVANCE, 'Bf5'))]).toEqual(['e7e6']);
  });
});
