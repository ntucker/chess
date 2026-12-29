import { describe, expect, it } from '@jest/globals';

import { answerSchema } from './answer';
import { fits } from './schema';

const withIdea = (idea: unknown) => ({
  id: 'a',
  notes: [{ about: 'move', text: 'Your pawn holds d5.', ideas: [idea] }],
});

describe('fits', () => {
  it('takes an answer of the shape asked for', () => {
    for (const idea of [
      { type: 'purpose', from: 'c6', relation: 'defends', targets: ['d5'] },
      { type: 'threat', side: 'black', move: 'Nf6' },
      { type: 'plan', side: 'black', routes: [{ from: 'g8', to: 'f6' }] },
      { type: 'structure', side: 'black', features: [{ kind: 'pawnBreak', move: 'c5' }] },
    ])
      expect(fits(answerSchema(), withIdea(idea))).toBe(true);
  });

  it('refuses one with an idea that lacks a field, or has a wrong or unknown one', () => {
    for (const idea of [
      null,
      { type: 'structure', side: 'white' },
      { type: 'threat', side: 'black' },
      { type: 'purpose', from: 'c6', relation: 'defends', targets: ['the pawn'] },
      { type: 'threat', side: 'black', move: 'Nf6', why: 'it forks' },
      { type: 'hunch' },
    ])
      expect(fits(answerSchema(), withIdea(idea))).toBe(false);
    expect(fits(answerSchema({ named: ['name'] }), { id: 'a', notes: [] })).toBe(false);
  });
});
