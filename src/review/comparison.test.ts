import { describe, expect, it } from '@jest/globals';

import type { BookLabel } from '@/analysis/quality';
import type { FinalAnalysis } from '@/evaluation/evaluation';
import { legalMoveCountAt, replay } from '@/game/replay';

import { compareMove } from './comparison';
import { movesGivenUp } from './refine';
import { labelInstead, type ReviewInput } from './review';

/** A final analysis of lines (move, White's advantage in pawns), best first. */
const analysis = (...lines: [string, number][]): FinalAnalysis => ({
  lines: lines.map(([uci, pawns]) => ({ uci, evaluation: { score: 0.5 + pawns / 20, pawns } })),
  depth: 18,
  final: true,
});

// 1.e4 e5 2.Nf3.
const plies = replay(['e2e4', 'e7e5', 'g1f3']);

/** The game with the final analyses `analyses`, and its moves' book labels. */
const game = (analyses: ReviewInput['analyses'], book: ReviewInput['book'] = []): ReviewInput => ({
  plies,
  book,
  legal: plies.map(({ fen }) => legalMoveCountAt(fen)),
  analyses,
  failed: new Set(),
  givenUp: movesGivenUp(plies),
});

const noBook: ReadonlyMap<string, BookLabel> = new Map();

/** Each of Stockfish's moves beside 2.Nf3, with its label, `book` being the guide's book moves there. */
const labels = (before: FinalAnalysis, book = noBook) =>
  compareMove(game([undefined, undefined, before]), 3, 'white', book).others.map(
    ({ uci, label }) => [uci, label.quality],
  );

describe('compareMove', () => {
  it("lists Stockfish's other top moves beside the move played, as changes for the learner", () => {
    // White's 2.Nf3, for Black.
    const before = analysis(['b1c3', 0.4], ['g1f3', 0.3], ['f1c4', 0.1]);
    expect(compareMove(game([undefined, undefined, before]), 3, 'black', noBook)).toMatchObject({
      played: {
        uci: 'g1f3',
        san: 'Nf3',
        change: { label: '+0.1', description: '0.1 pawns better for you' },
      },
      others: [
        { uci: 'b1c3', san: 'Nc3', change: { label: '0.0', description: 'No change' } },
        {
          uci: 'f1c4',
          san: 'Bc4',
          change: { label: '+0.3', description: '0.3 pawns better for you' },
        },
      ],
    });
  });

  it("measures a move Stockfish didn't list by the position it reached", () => {
    const before = analysis(['b1c3', 0.4], ['f1c4', 0.3], ['d2d4', 0.2]);
    const after = analysis(['b8c6', 0.6]);
    const { played } = compareMove(game([undefined, undefined, before, after]), 3, 'white', noBook);
    expect(played).toEqual({
      uci: 'g1f3',
      san: 'Nf3',
      // Never better than the list's last move (`judgement`): 0.2, not 0.6.
      change: { label: '−0.2', description: '0.2 pawns worse for you' },
    });
  });

  it('has no changes and no other moves until the search before the move is final', () => {
    expect(compareMove(game([]), 3, 'white', noBook)).toEqual({
      played: { uci: 'g1f3', san: 'Nf3', change: undefined },
      others: [],
    });
  });

  it('has no changes and no other moves beside a book move, which is never searched', () => {
    const before = analysis(['b1c3', 0.4], ['g1f3', 0.3]);
    const { played, others } = compareMove(
      game([undefined, undefined, before], [undefined, undefined, 'book']),
      3,
      'white',
      noBook,
    );
    expect([played.change, others]).toEqual([undefined, []]);
  });

  it("labels each of Stockfish's moves as it would be played in place of the game's", () => {
    // Labelled by what each gives away: best, good, a blunder.
    expect(labels(analysis(['b1c3', 0.4], ['f1c4', 0.1], ['d1h5', -5]))).toEqual([
      ['b1c3', 'best'],
      ['f1c4', 'good'],
      ['d1h5', 'blunder'],
    ]);
    // The only good move, its second losing a lot: Great, as the review labels it played.
    expect(labels(analysis(['b1c3', 0.4], ['f1c4', -2], ['d2d4', -3]))[0]).toEqual([
      'b1c3',
      'great',
    ]);
    // The guide's own move reads Book, as a try or a side line of it does.
    expect(labels(analysis(['b1c3', 0.4], ['f1c4', 0.1]), new Map([['f1c4', 'book']]))).toEqual([
      ['b1c3', 'best'],
      ['f1c4', 'book'],
    ]);
  });

  it('gives a move not legal there no label, rather than a search to wait for', () => {
    expect(labelInstead(game([]), 2, { uci: 'e1e8' })).toMatchObject({ status: 'failed' });
  });
});
