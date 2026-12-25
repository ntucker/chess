import { describe, expect, it } from '@jest/globals';

import { legalMoveCountAt, replay } from '@/game/replay';
import type { Lesson } from '@/lesson/lesson';
import { withMoves } from '@/lesson/lesson.fixture';

import { movesGivenUp } from './refine';
import { guideAnswer, hiddenAnswers, type MomentOf, momentAt } from './retry';
import { judgedMove, listing, waitingMove } from './review.fixture';
import { startReview } from './screen';

// 1.e4 e5 2.Qh5, White's mistake, reviewed for White.
const LINE = ['e2e4', 'e7e5', 'd1h5'];
const PLIES = replay(LINE);
/** Before 2.Qh5: Nf3 0.55, Nc3 0.53 and Bc4 0.52 for White. */
const BEFORE = listing(['g1f3', 0.55], ['b1c3', 0.53], ['f1c4', 0.52]);
const MISTAKE = judgedMove(2, 'mistake', 0.55, 0.4);
/** The game as the review judges it, its position before 2.Qh5 searched. */
const GAME = {
  plies: PLIES,
  book: [],
  legal: PLIES.map(({ fen }) => legalMoveCountAt(fen)),
  analyses: [undefined, undefined, BEFORE, undefined],
  failed: new Set<number>(),
  givenUp: movesGivenUp(PLIES),
};

/** The moment at 2.Qh5 (ply 3), with `input` over a mistake and no tries. */
const momentOf = (input: Partial<MomentOf> = {}, screen: Partial<MomentOf['screen']> = {}) =>
  momentAt({
    game: GAME,
    moves: [judgedMove(0, 'best'), judgedMove(1, 'best'), MISTAKE],
    learner: 'white',
    practice: true,
    book: new Map(),
    answered: false,
    tryAnalyses: [],
    tryFailed: [],
    ...input,
    screen: { ...startReview(''), ply: 3, ...screen },
  });

const tried = (...ucis: string[]) => new Map([[3, ucis]]);

describe('momentAt', () => {
  it("hides Stockfish's moves at the learner's mistake, with Stockfish's best as the answer", () => {
    expect(momentOf()).toMatchObject({
      canRetry: true,
      hidden: 'until retry',
      revealed: false,
      answer: { uci: 'g1f3', san: 'Nf3', quality: 'best' },
      board: 'game',
    });
  });

  it('shows everything at once outside Practice: the answer, and nothing to retry', () => {
    expect(momentOf({ practice: false })).toMatchObject({
      canRetry: false,
      hidden: undefined,
      revealed: true,
      answer: { uci: 'g1f3' },
      playOn: ['e2e4', 'e7e5', 'g1f3'],
    });
  });

  it('passes a listed try that is better than the move, at once', () => {
    const moment = momentOf({}, { tries: tried('b1c3'), board: 'try' });
    expect(moment.tries).toEqual([
      {
        uci: 'b1c3',
        san: 'Nc3',
        status: 'judged',
        quality: 'good',
        loss: expect.closeTo(0.02),
        change: expect.objectContaining({ label: expect.any(String) }),
        passed: true,
      },
    ]);
    expect(moment).toMatchObject({ revealed: true, hidden: undefined, searching: undefined });
    // The board shows the try, badged, with the game's move as the danger it was.
    expect(moment).toMatchObject({ shownMove: 'b1c3', badge: 'good', arrow: 'd1h5' });
  });

  it('waits on the search after a try Stockfish did not list, and searches it first', () => {
    const moment = momentOf({}, { tries: tried('g1f3', 'a2a3') });
    expect(moment.tries[1]).toEqual({ uci: 'a2a3', san: 'a3', status: 'waiting' });
    expect(moment.searching).toBe(1);
  });

  it('judges an unlisted try by the position it reached, and keeps the answer hidden when it fails', () => {
    const moment = momentOf({ tryAnalyses: [listing(['e7e5', 0.3])] }, { tries: tried('a2a3') });
    expect(moment.tries[0]).toMatchObject({ status: 'judged', quality: 'blunder', passed: false });
    expect(moment).toMatchObject({ hidden: 'until retry', revealed: false });
  });

  it("marks a try whose search gave up, and doesn't search it again", () => {
    const moment = momentOf({ tryFailed: [true] }, { tries: tried('a2a3') });
    expect(moment.tries[0].status).toBe('failed');
    expect(moment.searching).toBeUndefined();
  });

  it('marks a try not legal there as failed, never searched', () => {
    const moment = momentOf({}, { tries: tried('a1a8') });
    expect(moment.tries[0].status).toBe('failed');
    expect(moment.searching).toBeUndefined();
  });

  it("doesn't pass a try no better than the move", () => {
    // The game's own move again: the store has the position it reaches.
    const repeated = momentOf({ tryAnalyses: [listing(['b8c6', 0.4])] }, { tries: tried('d1h5') });
    expect(repeated.tries[0]).toMatchObject({ status: 'judged', passed: false });
  });

  it('reveals the answer once Show best is pressed, on the board too', () => {
    const moment = momentOf({ answered: true }, { board: 'answer' });
    expect(moment).toMatchObject({ revealed: true, hidden: undefined, canRetry: true });
    expect(moment).toMatchObject({ shownMove: 'g1f3', badge: 'best', arrow: 'd1h5' });
  });

  it('draws no arrow for the game move after a try with the same piece', () => {
    // 2.Qf3, the queen again: d1 stands empty on the board.
    const moment = momentOf(
      { tryAnalyses: [listing(['b8c6', 0.56])] },
      { tries: tried('d1f3'), board: 'try' },
    );
    expect(moment).toMatchObject({ revealed: true, shownMove: 'd1f3', arrow: undefined });
  });

  it('has nothing to retry where the board waits for a try already, and badges nothing', () => {
    expect(momentOf({}, { board: 'retry' })).toMatchObject({ canRetry: false, badge: undefined });
  });

  it("badges the game's move, with no arrow, until a try or the answer is on the board", () => {
    expect(momentOf()).toMatchObject({ badge: 'mistake', arrow: undefined });
    const missed = momentOf(
      { tryAnalyses: [listing(['e7e5', 0.3])] },
      { tries: tried('a2a3'), board: 'try' },
    );
    expect(missed).toMatchObject({ badge: 'blunder', arrow: undefined });
  });

  describe('the line "Play on from here" starts from', () => {
    it('is none until the moment is revealed', () => {
      expect(momentOf().playOn).toBeUndefined();
      const missed = momentOf({ tryAnalyses: [listing(['e7e5', 0.3])] }, { tries: tried('a2a3') });
      expect(missed.playOn).toBeUndefined();
    });

    it('is the try or the answer the board shows', () => {
      expect(momentOf({}, { tries: tried('b1c3'), board: 'try' }).playOn).toEqual([
        ...LINE.slice(0, 2),
        'b1c3',
      ]);
      expect(momentOf({ answered: true }, { board: 'answer' }).playOn).toEqual([
        ...LINE.slice(0, 2),
        'g1f3',
      ]);
    });

    it('is the latest try that passed, else the answer, once the board shows something else', () => {
      // Nc3 passed, then a3 missed: the board shows a3.
      const after = momentOf(
        { tryAnalyses: [undefined, listing(['e7e5', 0.3])] },
        { tries: tried('b1c3', 'a2a3'), board: 'try' },
      );
      expect(after.playOn).toEqual([...LINE.slice(0, 2), 'b1c3']);
      expect(momentOf({ answered: true }).playOn).toEqual([...LINE.slice(0, 2), 'g1f3']);
    });
  });

  it("shows a fine move's and the opponent's comparison at once", () => {
    const fine = momentOf({
      moves: [judgedMove(0, 'best'), judgedMove(1, 'best'), judgedMove(2, 'good')],
    });
    expect(fine).toMatchObject({ canRetry: false, hidden: undefined, answer: undefined });
    const theirs = momentOf({ learner: 'black' });
    expect([theirs.canRetry, theirs.hidden]).toEqual([false, undefined]);
  });

  it('retries a missed chance, but not a brilliant or great move', () => {
    const labelled = (quality: 'miss' | 'brilliant' | 'great') =>
      momentOf({
        moves: [judgedMove(0, 'best'), judgedMove(1, 'best'), judgedMove(2, quality, 0.55, 0.4)],
      });
    expect(labelled('miss')).toMatchObject({ canRetry: true, hidden: 'until retry' });
    expect(labelled('brilliant')).toMatchObject({ canRetry: false, hidden: undefined });
    expect(labelled('great')).toMatchObject({ canRetry: false, hidden: undefined });
  });

  it("hides the learner's move still waiting for its label, with nothing to retry yet", () => {
    const waiting = momentOf({ moves: [judgedMove(0), judgedMove(1), waitingMove(2)] });
    expect(waiting).toMatchObject({ canRetry: false, hidden: 'until judged' });
  });

  describe('where the learner left the guide', () => {
    const guide = {
      uci: 'g1f3',
      quality: 'book',
      practice: { pathname: '/lesson/x', params: {} },
    } as const;
    const leftGood = {
      moves: [judgedMove(0), judgedMove(1), judgedMove(2, 'good', 0.55, 0.53)],
      leftAt: 2,
      book: new Map([['g1f3', 'book']] as const),
      guide,
    };

    it("is retried even after a good move, with the guide's move as the answer", () => {
      expect(momentOf(leftGood)).toMatchObject({
        canRetry: true,
        hidden: 'until retry',
        answer: { uci: 'g1f3', quality: 'book', guide },
      });
    });

    it("passes the guide's move, labelled book, but no Stockfish move no better than the game's", () => {
      expect(momentOf(leftGood, { tries: tried('g1f3') }).tries[0]).toMatchObject({
        quality: 'book',
        passed: true,
      });
      expect(momentOf(leftGood, { tries: tried('b1c3') }).revealed).toBe(false);
    });

    it("answers with an opportunity's move, and passes it, under its own label", () => {
      const found = { ...guide, quality: 'opportunity' } as const;
      const leftFound = {
        ...leftGood,
        book: new Map([['g1f3', 'opportunity']] as const),
        guide: found,
      };
      expect(momentOf(leftFound).answer).toMatchObject({ quality: 'opportunity', guide: found });
      expect(momentOf(leftFound, { tries: tried('g1f3') }).tries[0]).toMatchObject({
        quality: 'opportunity',
        passed: true,
      });
    });
  });
});

describe('hiddenAnswers', () => {
  /** What the game still hides, White's 2.Qh5 a mistake, its positions keyed `at 0` to `at 3`. */
  const hides = (input: Partial<Parameters<typeof hiddenAnswers>[0]> = {}) => {
    const { positions, toRetry } = hiddenAnswers({
      game: GAME,
      moves: [judgedMove(0, 'best'), judgedMove(1, 'best'), MISTAKE],
      keys: ['at 0', 'at 1', 'at 2', 'at 3'],
      learner: 'white',
      practice: true,
      answered: new Set(),
      ...input,
    });
    return { positions: Object.fromEntries(positions), toRetry: [...toRetry] };
  };
  const NONE = { positions: {}, toRetry: [] };

  it("hides the answer to the learner's mistake at its position until it is found", () => {
    expect(hides()).toEqual({ positions: { 'at 2': 'until found' }, toRetry: [2] });
  });

  it('hides nothing outside Practice, for the other side, or once the answer was shown', () => {
    expect(hides({ practice: false })).toEqual(NONE);
    expect(hides({ learner: 'black' })).toEqual(NONE);
    expect(hides({ answered: new Set(['at 2']) })).toEqual(NONE);
  });

  it('shows an answer everywhere its position comes back, once shown at one of its moves', () => {
    const keys = ['at 2', 'at 1', 'at 2', 'at 3'];
    const moves = [judgedMove(0, 'mistake', 0.55, 0.4), judgedMove(1, 'best'), MISTAKE];
    const game = { ...GAME, analyses: [BEFORE, undefined, BEFORE, undefined] };
    expect(hides({ game, moves, keys }).toRetry).toEqual([0, 2]);
    expect(hides({ game, moves, keys, answered: new Set(['at 2']) })).toEqual(NONE);
  });

  it('hides an answer until it is found, though a move from there still waits', () => {
    const keys = ['at 2', 'at 1', 'at 2', 'at 3'];
    const game = { ...GAME, analyses: [BEFORE, undefined, BEFORE, undefined] };
    const mistake = judgedMove(0, 'mistake', 0.55, 0.4);
    expect(hides({ game, keys, moves: [mistake, judgedMove(1), waitingMove(2)] })).toEqual({
      positions: { 'at 2': 'until found' },
      toRetry: [0],
    });
    expect(hides({ game, keys, moves: [waitingMove(0), judgedMove(1), MISTAKE] })).toEqual({
      positions: { 'at 2': 'until found' },
      toRetry: [2],
    });
  });

  it("hides a move's position until it is judged, with nothing to retry yet", () => {
    const moves = [judgedMove(0), judgedMove(1), waitingMove(2)];
    expect(hides({ moves })).toEqual({ positions: { 'at 2': 'until judged' }, toRetry: [] });
  });

  it('hides the answer where the learner left the guide, after a good move too', () => {
    const moves = [judgedMove(0), judgedMove(1), judgedMove(2, 'good')];
    expect(hides({ moves })).toEqual(NONE);
    expect(hides({ moves, leftAt: 2 }).toRetry).toEqual([2]);
  });
});

describe('guideAnswer', () => {
  const lesson = {
    id: 'caro',
    positions: {
      // After 1.e4: the guide's c6, an opportunity's d5, and e5 as a move it doesn't recommend.
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -': {
        variation: 'main',
        moves: [
          { uci: 'e7e5' },
          { uci: 'c7c6', book: true, notes: [{ text: 'Solid.' }] },
          { uci: 'd7d5', book: true, found: true },
        ],
      },
      'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -': {
        variation: 'advance',
        moves: [],
      },
    },
  } as unknown as Lesson;

  it('answers with the first book move, its note and its line', () => {
    expect(guideAnswer(lesson, ['e2e4'])).toEqual({
      uci: 'c7c6',
      quality: 'book',
      note: 'Solid.',
      practice: { pathname: '/lesson/caro', params: { variation: 'advance' } },
    });
  });

  it("answers with an opportunity's move under its own label where it is the first", () => {
    const key = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -';
    const found = withMoves(lesson, key, () => [{ uci: 'd7d5', book: true, found: true }]);
    expect(guideAnswer(found, ['e2e4'])).toMatchObject({ uci: 'd7d5', quality: 'opportunity' });
  });

  it("practises the variation the answer is played in where it ends the guide's line", () => {
    const key = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -';
    const ending = withMoves(lesson, key, () => [{ uci: 'g8f6', book: true }]);
    expect(guideAnswer(ending, ['e2e4'])).toMatchObject({
      uci: 'g8f6',
      practice: { params: { variation: 'main' } },
    });
  });

  it('has nothing beyond the guide', () => {
    expect(guideAnswer(lesson, ['d2d4'])).toBeUndefined();
  });
});
