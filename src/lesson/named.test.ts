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

  it("takes a square as the learner's next pawn move there", () => {
    expect(names({ text: 'Strike with c5 now.' })).toEqual(['c6c5']);
  });

  it('takes the moves its ideas draw as arrows', () => {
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
        { type: 'purpose', from: 'd5', relation: 'attacks', targets: ['e4'] },
        { type: 'trap', moves: ['c8g4', 'd1b3', 'b7b6', 'f3e5'], learnerFalls: true },
      ],
    };
    // A line draws only its first move, and a trap its first two: the rest plays back.
    expect(names(note)).toEqual([
      'b8f5',
      'c6c5',
      'c8f5',
      'c8g4',
      'c8g6',
      'd1b3',
      'd5e4',
      'e7e6',
      'f1d3',
    ]);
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
