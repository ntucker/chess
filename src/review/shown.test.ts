import { describe, expect, it } from '@jest/globals';

import { uciLine } from '@/lesson/lesson.fixture';
import { MEETING_INDEX, meetingGuides } from '@/lesson/openings.fixture';
import { playedGuides } from '@/opportunity/saved';

import { listing } from './review.fixture';
import { startReview } from './screen';
import { shownReview } from './shown';

/** The review of White's game of `sans` against the guides it goes through, White having studied `studied`. */
const reviewOf = (sans: string[], studied: readonly string[] = []) => {
  const moves = uciLine(...sans);
  return shownReview({
    moves,
    learner: 'white',
    practice: false,
    guides: playedGuides(meetingGuides(moves), () => [], MEETING_INDEX, 'white'),
    studied: ({ id }) => studied.includes(id),
    screen: startReview('', 0),
    searches: { analysis: () => undefined, error: () => undefined },
  }).view;
};

describe('shownReview', () => {
  it('keeps the book moves of the openings before the first guide, which nobody leaves', () => {
    // 2.Bc4 is in no opening; 3.Nf3 gets to the Italian.
    const { book, theory } = reviewOf(['e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Nf6', 'Ng5']);
    expect(book.map((label) => !!label)).toEqual([true, false, false, false, false, false, true]);
    expect(theory?.departure).toEqual({ kind: 'followed' });
  });

  it('retries leaving a guide only where its own lesson was studied', () => {
    // 4.d3 leaves the Italian, which the Boden-Kieseritzky's game goes on in.
    const game = ['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'd3'];
    expect(reviewOf(game, ['boden-kieseritzky']).moments).toEqual([]);
    expect(reviewOf(game, ['italian']).moments).toEqual([7]);
  });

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

  it('explores from the position the board shows, the start too, but not on a retry', () => {
    const exploreFrom = (ply: number, screen = {}) =>
      shownReview({
        moves: ['e2e4', 'e7e5', 'd1h5'],
        learner: 'white',
        practice: true,
        screen: { ...startReview('', ply), ...screen },
        searches: { analysis: () => undefined, error: () => undefined },
      }).view.exploreFrom;
    expect(exploreFrom(0)).toEqual([]);
    expect(exploreFrom(2)).toEqual(['e2e4', 'e7e5']);
    const lines = new Map([[2, ['g1f3', 'b8c6']]]);
    expect(exploreFrom(2, { lines, board: { side: 1 } })).toEqual(['e2e4', 'e7e5', 'g1f3']);
    expect(exploreFrom(3, { board: 'retry' })).toBeUndefined();
  });

  it('plays on from the position the board shows, but for the start, a retry or a finished game', () => {
    const playOnFrom = (moves: readonly string[], ply: number, screen = {}) =>
      shownReview({
        moves,
        learner: 'white',
        practice: true,
        screen: { ...startReview('', ply), ...screen },
        searches: { analysis: () => undefined, error: () => undefined },
      }).view.playOnFrom;
    const game = ['e2e4', 'e7e5', 'd1h5'];
    // The move the game played, the learner's or the opponent's, judged yet or not.
    expect(playOnFrom(game, 3)).toEqual(game);
    expect(playOnFrom(game, 2)).toEqual(['e2e4', 'e7e5']);
    const lines = new Map([[2, ['g1f3', 'b8c6']]]);
    expect(playOnFrom(game, 2, { lines, board: { side: 1 } })).toEqual(['e2e4', 'e7e5', 'g1f3']);
    const tries = new Map([[3, ['b1c3']]]);
    expect(playOnFrom(game, 3, { tries, board: 'try' })).toEqual(['e2e4', 'e7e5', 'b1c3']);
    expect(playOnFrom(game, 3, { board: 'retry' })).toBeUndefined();
    expect(playOnFrom(game, 0)).toBeUndefined();
    // Fool's mate: nothing is left to play.
    expect(playOnFrom(['f2f3', 'e7e5', 'g2g4', 'd8h4'], 4)).toBeUndefined();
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
