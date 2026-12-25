import { describe, expect, it } from '@jest/globals';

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
});
