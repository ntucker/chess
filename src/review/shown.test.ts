import { describe, expect, it } from '@jest/globals';

import type { Lesson } from '@/lesson/lesson';
import { uciLine } from '@/lesson/lesson.fixture';
import { MEETING_INDEX, MEETING_LESSONS, meetingGuides } from '@/lesson/openings.fixture';
import { playedGuides } from '@/opportunity/saved';
import type { LessonId } from '@/resources/lesson';

import { listing } from './review.fixture';
import { startReview } from './screen';
import { shownReview } from './shown';
import { judgingGuides } from './theory';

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

  it('passes a move of the lesson named, though the game leads to no lesson and it scores no better', () => {
    const moves = uciLine('e4', 'e5', 'f3');
    const analyses = new Map([
      ['e2e4 e7e5', listing(['d2d4', 0.55], ['g1f3', 0.45], ['f2f3', 0.45])],
      [moves.join(' '), listing(['b8c6', 0.45])],
    ]);
    const lessons: Partial<Record<LessonId, Lesson>> = MEETING_LESSONS;
    const retry = (named: 'boden-kieseritzky' | undefined, tried?: string) => {
      const guides = judgingGuides(MEETING_INDEX, 'white', named, moves);
      return shownReview({
        moves,
        learner: 'white',
        practice: true,
        // As `useReview` plays them: a game in no guide has nothing to compare with.
        guides: guides.length
          ? playedGuides(
              guides.map(({ id, ply }) => ({ lesson: lessons[id]!, ply })),
              () => [],
              MEETING_INDEX,
              'white',
            )
          : [],
        screen: { ...startReview('', 3), tries: new Map(tried ? [[3, [tried]]] : []) },
        searches: {
          analysis: (line) => analyses.get(line.join(' ')) ?? listing(['b8c6', 0.45]),
          error: () => undefined,
        },
      }).view.moment;
    };
    // As Practice names it there (LookOutPage.web.test.tsx).
    expect(retry('boden-kieseritzky').revealed).toBe(false);
    expect(retry('boden-kieseritzky', 'a2a3').revealed).toBe(false);
    expect(retry('boden-kieseritzky', 'g1f3').revealed).toBe(true);
    // Unnamed, no guide has 2.Nf3 for this game.
    expect(retry(undefined, 'g1f3').revealed).toBe(false);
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

  it('explores and plays on from the position the board shows', () => {
    /** The lines Explore and Play on start from, `[explore, play on]`. */
    const from = (moves: readonly string[], ply: number, screen = {}) => {
      const { view } = shownReview({
        moves,
        learner: 'white',
        practice: true,
        screen: { ...startReview('', ply), ...screen },
        searches: { analysis: () => undefined, error: () => undefined },
      });
      return [view.exploreFrom, view.playOnFrom];
    };
    const both = (line: readonly string[]) => [line, line];
    const game = ['e2e4', 'e7e5', 'd1h5'];
    // The move the game played, the learner's or the opponent's, judged yet or not.
    expect(from(game, 3)).toEqual(both(game));
    expect(from(game, 2)).toEqual(both(['e2e4', 'e7e5']));
    const lines = new Map([[2, ['g1f3', 'b8c6']]]);
    expect(from(game, 2, { lines, board: { side: 1 } })).toEqual(both(['e2e4', 'e7e5', 'g1f3']));
    const tries = new Map([[3, ['b1c3']]]);
    expect(from(game, 3, { tries, board: 'try' })).toEqual(both(['e2e4', 'e7e5', 'b1c3']));
    // A retry's move is still to find.
    expect(from(game, 3, { board: 'retry' })).toEqual([undefined, undefined]);
    // The start is there to explore, and so is Fool's mate, with nothing left to play.
    expect(from(game, 0)).toEqual([[], undefined]);
    const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
    expect(from(mate, 4)).toEqual([mate, undefined]);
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
