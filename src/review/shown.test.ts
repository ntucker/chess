import { describe, expect, it } from '@jest/globals';

import { listing } from './review.fixture';
import { startReview } from './screen';
import { shownReview } from './shown';

describe('shownReview', () => {
  it("doesn't label a side line's moves with the book moves given for the game's", () => {
    // 1.e4 e5, both book, and 1...c5 tried in place of 1...e5, with nothing searched yet.
    const { view } = shownReview({
      moves: ['e2e4', 'e7e5'],
      book: ['book', 'book'],
      learner: 'black',
      practice: false,
      screen: { ...startReview('', 1), lines: new Map([[1, ['c7c5']]]), board: { side: 1 } },
      searches: { analysis: () => undefined, error: () => undefined },
    });
    expect(view.moves.map(({ quality }) => quality)).toEqual(['book', 'book']);
    expect(view.side?.shown?.move).toMatchObject({ san: 'c5', status: 'waiting' });
  });

  it('says a waiting move hides its answer until found where an earlier retry still does', () => {
    // 1.Na3, a mistake, then back to the start by 2.Nb1 Ng8, and 3.Nf3 not searched yet.
    const analyses = new Map([
      ['', listing(['e2e4', 0.55], ['d2d4', 0.54])],
      ['b1a3', listing(['e7e5', 0.35], ['d7d5', 0.36])],
    ]);
    const hiddenAt = (ply: number) =>
      shownReview({
        moves: ['b1a3', 'g8f6', 'a3b1', 'f6g8', 'g1f3'],
        learner: 'white',
        practice: true,
        screen: startReview('', ply),
        searches: { analysis: (line) => analyses.get(line.join(' ')), error: () => undefined },
      }).view.hidden;
    expect(hiddenAt(1)).toBe('until retry');
    expect(hiddenAt(5)).toBe('until found');
    // 2.Nb1, from a position no retry hides, waits for its own label.
    expect(hiddenAt(3)).toBe('until judged');
  });
});
