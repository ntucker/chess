import { describe, expect, it } from '@jest/globals';

import { replay } from '@/game/replay';
import { uciLine } from '@/lesson/lesson.fixture';

import { judgeMove, type ReviewQuality } from '@/analysis/quality';
import { qualityLooks } from '@/theme/moveQuality';

import { movesGivenUp } from './refine';
import {
  isFine,
  judgedPosition,
  LABELS_BEST_FIRST,
  moments,
  nextMoment,
  reviewMoves,
  shownQuality,
  tally,
} from './review';
import { bookMove, judgedMove, listing, partial, waitingMove } from './review.fixture';

const line = uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4');
const plies = replay(line);
const legal = plies.map(() => 20);
const none: ReadonlySet<number> = new Set();
const givenUp = movesGivenUp(plies);

describe('reviewMoves', () => {
  it("labels each move from its positions' final analyses, as the game does", () => {
    const analyses = [
      listing(['e2e4', 0.53]),
      listing(['e7e5', 0.53]),
      listing(['g1f3', 0.53]),
      listing(['b8c6', 0.53]),
      listing(['f1c4', 0.52]),
      listing(['g8f6', 0.52]),
      undefined,
    ];
    const moves = reviewMoves({ plies, book: [], legal, analyses, failed: none, givenUp });
    expect(moves.map(({ quality }) => quality)).toEqual([
      'best',
      'best',
      'best',
      'best',
      'best',
      undefined,
    ]);
    // 5...Nd4 isn't listed, so it waits for the position after it.
    const later = reviewMoves({
      plies,
      book: [],
      legal,
      analyses: [...analyses.slice(0, -1), listing(['f3d4', 0.75])],
      failed: none,
      givenUp,
    });
    expect(later[5]).toEqual({
      ply: 5,
      mover: 'black',
      status: 'judged',
      quality: 'blunder',
      before: 1 - 0.52,
      after: 1 - 0.75,
    });
  });

  it('shows a waiting move the label its sketches give it, until final analyses confirm one', () => {
    // 1.e4 sketched as the top move, 1...e5 not sketched yet.
    const reached = [partial(12, ['e2e4', 0.53])];
    const moves = reviewMoves({
      plies,
      book: [],
      legal,
      analyses: [],
      failed: none,
      givenUp,
      reached,
    });
    expect(moves[0]).toEqual({ ply: 0, mover: 'white', status: 'waiting', sketch: 'best' });
    expect([shownQuality(moves[0]), shownQuality(moves[1])]).toEqual(['best', undefined]);
    // The final analysis's label replaces it.
    const final = listing(['d2d4', 0.6], ['e2e4', 0.53]);
    const confirmed = reviewMoves({
      plies,
      book: [],
      legal,
      analyses: [final],
      failed: none,
      givenUp,
      reached: [final],
    });
    expect(shownQuality(confirmed[0])).toBe('inaccuracy');
  });

  it('shows no label from a search shallower than a sketch, which swings too much', () => {
    const [shallow] = reviewMoves({
      plies,
      book: [],
      legal,
      analyses: [],
      failed: none,
      givenUp,
      reached: [partial(11, ['d2d4', 0.6], ['e2e4', 0.1])],
    });
    expect(shownQuality(shallow)).toBeUndefined();
  });

  it('labels book moves without analyses, and forced moves best, as the game does', () => {
    const moves = reviewMoves({
      plies,
      book: ['book', undefined, 'book'],
      legal: [20, 1, 20, 20, 20, 20, 20],
      analyses: [],
      failed: none,
      givenUp,
    });
    expect(moves.slice(0, 3)).toEqual([
      { ply: 0, mover: 'white', status: 'book', quality: 'book' },
      { ply: 1, mover: 'black', status: 'forced', quality: 'best' },
      { ply: 2, mover: 'white', status: 'book', quality: 'book' },
    ]);
  });
});

describe('reviewMoves against the game', () => {
  /** Only the position before 5...Nd4 is final, and it doesn't list the move. */
  const needsAfter = [...Array(5).fill(undefined), listing(['g8f6', 0.52])];

  it("labels each move as the live game's judgeMove does", () => {
    const analyses = [
      listing(['e2e4', 0.53]),
      listing(['e7e5', 0.53], ['c7c6', 0.5]),
      listing(['b1c3', 0.55], ['g1f3', 0.53]),
      listing(['b8c6', 0.53]),
      listing(['f1c4', 0.52]),
      listing(['g8f6', 0.52]),
      listing(['f3d4', 0.75]),
    ];
    const live = plies
      .slice(0, -1)
      .map(({ turn }, n) => judgeMove(analyses[n], analyses[n + 1], plies[n + 1].move!.uci, turn));
    const review = reviewMoves({ plies, book: [], legal, analyses, failed: none, givenUp }).map(
      ({ quality }) => quality,
    );
    expect(review).toEqual(live);
    expect(review).toContain('good');
  });

  it('marks a move failed when a position its label needs failed to search', () => {
    const analyses = [listing(['e2e4', 0.53]), undefined];
    const moves = reviewMoves({ plies, book: [], legal, analyses, failed: new Set([1]), givenUp });
    // 1.e4 is Stockfish's listed move, so it needs no position after it.
    expect(moves.slice(0, 3).map(({ status }) => status)).toEqual(['judged', 'failed', 'waiting']);
    // 5...Nd4 isn't listed, so it needs the position after it, which failed;
    // while the position before is still searching, it might yet list the move.
    expect(
      reviewMoves({
        plies,
        book: [],
        legal,
        analyses: needsAfter,
        failed: new Set([6]),
        givenUp,
      })[5].status,
    ).toBe('failed');
    expect(
      reviewMoves({ plies, book: [], legal, analyses: [], failed: new Set([6]), givenUp })[5]
        .status,
    ).toBe('waiting');
  });

  it('counts a failed position that finished anyway', () => {
    const analyses = [...needsAfter, listing(['f3d4', 0.75])];
    expect(
      reviewMoves({ plies, book: [], legal, analyses, failed: new Set([6]), givenUp })[5].quality,
    ).toBe('blunder');
  });
});

describe('judgedPosition', () => {
  it('searches only positions a move off the guide leads into or out of', () => {
    const book = ['book', 'book', 'book', undefined, 'book'] as const;
    expect([0, 1, 2, 3, 4, 5].map((ply) => judgedPosition(book, ply, 5))).toEqual([
      false,
      false,
      false,
      true,
      true,
      false,
    ]);
    // The final position, after a move off the guide.
    expect(judgedPosition(['book', undefined], 2, 2)).toBe(true);
  });
});

describe('moments', () => {
  const moves = [
    bookMove(0),
    judgedMove(1, 'blunder'),
    judgedMove(2, 'good'),
    judgedMove(3, 'mistake'),
    judgedMove(4, 'blunder'),
    judgedMove(5, 'inaccuracy'),
    waitingMove(6),
    judgedMove(7, 'brilliant'),
    judgedMove(8, 'great'),
    judgedMove(9, 'miss'),
  ];

  it("lists the learner's moves worth a look, and where they left the guide, in game order", () => {
    expect(moments(moves, 'white', 2)).toEqual([2, 4, 8]);
    expect(moments(moves, 'black')).toEqual([1, 3, 7, 9]);
    expect(moments(moves, 'black', 5)).toEqual([1, 3, 5, 7, 9]);
  });
});

describe('nextMoment', () => {
  it('goes to the earliest moment not visited, even one behind the board', () => {
    expect(nextMoment([7, 12, 20], new Set())).toBe(7);
    expect(nextMoment([7, 12, 20], new Set([7, 20]))).toBe(12);
    expect(nextMoment([7], new Set([7]))).toBeUndefined();
  });
});

describe('isFine', () => {
  it("holds for moves that gave nothing much away, the review's Brilliant and Great too", () => {
    const fine: ReviewQuality[] = ['best', 'good', 'brilliant', 'great'];
    const notFine: (ReviewQuality | undefined)[] = ['inaccuracy', 'miss', 'book', undefined];
    expect(fine.every(isFine)).toBe(true);
    expect(notFine.some(isFine)).toBe(false);
  });
});

describe('LABELS_BEST_FIRST', () => {
  it('lists every label once', () => {
    expect([...LABELS_BEST_FIRST].sort()).toEqual(Object.keys(qualityLooks).sort());
  });
});

describe('tally', () => {
  it("counts each label of a side's judged moves", () => {
    const moves = [
      bookMove(0),
      judgedMove(1, 'best'),
      judgedMove(2, 'blunder'),
      waitingMove(3),
      judgedMove(4, 'blunder'),
    ];
    expect(tally(moves, 'white')).toEqual({ book: 1, blunder: 2 });
    expect(tally(moves, 'black')).toEqual({ best: 1 });
  });
});
