import { describe, expect, it } from '@jest/globals';

import { cleanLineEnds } from './cleanRun';
import { checkLesson } from './check';
import { withMeasures, writeFinds, writeSetups } from './finds';
import type { Lesson, Mistake, PositionKey } from './lesson';
import { keyAfter, SAMPLE, uci, uciLine, withMoves } from './lesson.fixture';

/** A Black lesson 1.e4 c6 2.d4, whose line ends there. */
function lesson(): Lesson {
  const variation = SAMPLE.positions[keyAfter()].variation;
  const positions: Record<PositionKey, Lesson['positions'][PositionKey]> = {
    [keyAfter()]: { variation, moves: [{ uci: uci('e4') }] },
    [keyAfter('e4')]: { variation, moves: [{ uci: uci('e4', 'c6'), book: true }] },
    [keyAfter('e4', 'c6')]: { variation, moves: [{ uci: uci('e4', 'c6', 'd4') }] },
  };
  return { ...SAMPLE, side: 'black', positions };
}

/** Past the guide's end: 2...d5 3.Bd3? dxe4. */
const PAST_END = {
  line: uciLine('e4', 'c6', 'd4', 'd5'),
  mistake: uci('e4', 'c6', 'd4', 'd5', 'Bd3'),
  replies: [uci('e4', 'c6', 'd4', 'd5', 'Bd3', 'dxe4')],
  payoff: [],
  cost: 0.3,
};

/** Another find past the guide's end, at the same position: 2...d6 3.Bd3? Nf6. */
const BESIDE = {
  ...PAST_END,
  line: uciLine('e4', 'c6', 'd4', 'd6'),
  mistake: uci('e4', 'c6', 'd4', 'd6', 'Bd3'),
  replies: [uci('e4', 'c6', 'd4', 'd6', 'Bd3', 'Nf6')],
};

describe('writeFinds', () => {
  it("books the learner's moves past the guide's end, so a clean run reaches the cue", () => {
    const written = writeFinds(lesson(), [PAST_END]);
    expect(written.positions[keyAfter('e4', 'c6', 'd4')].moves).toEqual([
      { uci: uci('e4', 'c6', 'd4', 'd5'), book: true, found: true },
    ]);
    // The clean run plays on past the old end and stops before the opponent's mistake, as at a trap.
    expect(cleanLineEnds(written, keyAfter('e4'))).toEqual([keyAfter('e4', 'c6', 'd4', 'd5')]);
  });

  it("marks the moves it books as the opportunity's, and leaves the guide's book moves the guide's", () => {
    const written = writeFinds(lesson(), [PAST_END]);
    // 1...c6, on the way, was already the guide's book move.
    expect(written.positions[keyAfter('e4')].moves).toEqual([{ uci: uci('e4', 'c6'), book: true }]);
    // The reply that punishes 3.Bd3.
    expect(written.positions[keyAfter('e4', 'c6', 'd4', 'd5', 'Bd3')].moves).toEqual([
      { uci: uci('e4', 'c6', 'd4', 'd5', 'Bd3', 'dxe4'), book: true, found: true },
    ]);
  });

  it("leaves a later call's learner move unbooked where an earlier call's find booked another", () => {
    const guided = writeFinds(lesson(), [PAST_END]);
    expect(writeFinds(guided, [BESIDE]).positions[keyAfter('e4', 'c6', 'd4')].moves).toEqual([
      { uci: uci('e4', 'c6', 'd4', 'd5'), book: true, found: true },
      { uci: uci('e4', 'c6', 'd4', 'd6') },
    ]);
  });

  it("books each learner move past the guide's end when the finds are written together, in either order", () => {
    // So a clean run must pass each.
    for (const finds of [
      [PAST_END, BESIDE],
      [BESIDE, PAST_END],
    ]) {
      const moves = writeFinds(lesson(), finds).positions[keyAfter('e4', 'c6', 'd4')].moves;
      expect(moves.every(({ book }) => book)).toBe(true);
      expect(moves).toHaveLength(2);
    }
  });

  it('marks the mistake with its scores, then its line, in the order every lesson file keeps', () => {
    // 4.Bxe4, Act III, where games play 4.Be2 more: the mark stores its line.
    const afterReply = keyAfter('e4', 'c6', 'd4', 'd5', 'Bd3', 'dxe4');
    const often = {
      uci: uci('e4', 'c6', 'd4', 'd5', 'Bd3', 'dxe4', 'Be2'),
      games: [9, 9, 9, 9, 9],
    };
    const base = lesson();
    const variation = base.positions[keyAfter()].variation;
    const guided: Lesson = {
      ...base,
      positions: { ...base.positions, [afterReply]: { variation, moves: [often] } },
    };
    const payoff = [uci('e4', 'c6', 'd4', 'd5', 'Bd3', 'dxe4', 'Bxe4')];
    const gain = [0.1, 0.2, 0.3, 0.4, 0.5];
    const written = writeFinds(guided, [{ ...PAST_END, payoff, gain }]);
    const mark = written.positions[keyAfter('e4', 'c6', 'd4', 'd5')].moves.find(
      (move) => move.uci === PAST_END.mistake,
    )?.mistake;
    const line = [...PAST_END.replies, ...payoff];
    expect(JSON.stringify(mark)).toBe(JSON.stringify({ cost: 0.3, gain, line }));
  });

  it("leaves the opponent's moves past the guide's end unbooked", () => {
    // 2...d5 3.e5 c5 4.Bb5+? Nc6: 3.e5 is White's, past the end.
    const find = {
      ...PAST_END,
      line: uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'c5'),
      mistake: uci('e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'Bb5+'),
      replies: [uci('e4', 'c6', 'd4', 'd5', 'e5', 'c5', 'Bb5+', 'Nc6')],
    };
    const written = writeFinds(lesson(), [find]);
    expect(written.positions[keyAfter('e4', 'c6', 'd4', 'd5')].moves).toEqual([
      { uci: uci('e4', 'c6', 'd4', 'd5', 'e5') },
    ]);
    expect(written.positions[keyAfter('e4', 'c6', 'd4', 'd5', 'e5')].moves).toEqual([
      { uci: uci('e4', 'c6', 'd4', 'd5', 'e5', 'c5'), book: true, found: true },
    ]);
  });
});

describe('withMeasures', () => {
  it("puts each measure on its mark to a thousandth, keeping the mark's verdict and line", () => {
    const key = keyAfter('e4', 'c6');
    const line = [uci('e4', 'c6', 'Qg4', 'd5')];
    const marked = (mistake: Mistake): Lesson =>
      withMoves(lesson(), key, (moves) => [...moves, { uci: uci('e4', 'c6', 'Qg4'), mistake }]);
    const measured = withMeasures(marked({ verdict: 'losesMaterial', line }), [
      { key, uci: uci('e4', 'c6', 'Qg4'), cost: 0.41234, gain: [0.1006, 0.2, 0.3, 0.4, 0.5] },
    ]);
    expect(measured).toEqual(
      marked({ verdict: 'losesMaterial', line, cost: 0.412, gain: [0.101, 0.2, 0.3, 0.4, 0.5] }),
    );
  });
});

describe('writeSetups', () => {
  // 1...c6 sets up 2.Qh5?, which 2...d5 punishes (the numbers are made up).
  const setup = {
    line: uciLine('e4', 'c6'),
    measure: {
      won: [0.30049, 0.0004],
      score: [0.9, 0.8],
      cost: [0.0201, 0],
      lines: {
        games: [100, 100],
        moves: [
          { uci: uci('e4', 'c6', 'd4'), games: [90, 80], then: { moves: [], bestPlay: 0.45049 } },
          {
            uci: uci('e4', 'c6', 'Qh5'),
            games: [10, 20],
            cost: 0.20004,
            then: { moves: [{ uci: uci('e4', 'c6', 'Qh5', 'd5') }] },
          },
        ],
      },
    },
    mistakes: [{ uci: uci('e4', 'c6', 'Qh5'), cost: 0.2, reply: uci('e4', 'c6', 'Qh5', 'd5') }],
  };
  const scores = {
    // The start, a board the set-up after 1...c6 lies ahead of.
    [keyAfter()]: 0.5,
    [keyAfter('e4')]: 0.4404,
    [keyAfter('e4', 'c6')]: 0.45,
    // Not in the tree, so not written.
    [keyAfter('d4')]: 0.5,
  };
  const written = writeSetups(
    {
      ...lesson(),
      popularity: {
        ratingBands: [1000, 1200],
        speeds: ['blitz'],
        unanswered: 0,
        maia: [1100, 1300],
      },
    },
    [setup],
    scores,
  );

  it('keeps the measure and the best-play scores on their positions, to a thousandth', () => {
    expect(written.positions[keyAfter('e4', 'c6')]).toMatchObject({
      bestPlay: 0.45,
      // The second band's won share rounds to 0, so its score is 0 too.
      setup: { won: [0.3, 0], score: [0.9, 0], cost: [0.02, 0] },
    });
    expect(written.positions[keyAfter('e4')].bestPlay).toBe(0.44);
    expect(written.positions[keyAfter()].bestPlay).toBe(0.5);
    // The lines' costs and best-play score too.
    expect(written.positions[keyAfter('e4', 'c6')].setup?.lines).toEqual({
      ...setup.measure.lines,
      moves: [
        { ...setup.measure.lines.moves[0], then: { moves: [], bestPlay: 0.45 } },
        { ...setup.measure.lines.moves[1], cost: 0.2 },
      ],
    });
    expect(written.positions[keyAfter('d4')]).toBeUndefined();
  });

  it('marks each mistake with its cost and books the reply that punishes it, so the lesson checks', () => {
    expect(written.positions[keyAfter('e4', 'c6')].moves).toContainEqual({
      uci: uci('e4', 'c6', 'Qh5'),
      // The guide's choice rule plays the booked reply, so the mark stores no line.
      mistake: { cost: 0.2 },
    });
    expect(written.positions[keyAfter('e4', 'c6', 'Qh5')].moves).toEqual([
      { uci: uci('e4', 'c6', 'Qh5', 'd5'), book: true, found: true },
    ]);
    // The sample's variations name positions this small tree lacks.
    expect(checkLesson(written).filter(({ path }) => path.startsWith('positions'))).toEqual([]);
  });

  it("ends a set-up's lines where they reach another set-up, which stores the tree below", () => {
    const d5 = ['e4', 'c6', 'Qh5', 'd5'];
    const below = { games: [10, 20], moves: [{ uci: uci(...d5, 'exd5'), games: [5, 9] }] };
    const [d4, qh5] = setup.measure.lines.moves;
    const reaching = {
      ...setup,
      measure: {
        ...setup.measure,
        lines: {
          ...setup.measure.lines,
          moves: [d4, { ...qh5, then: { moves: [{ ...qh5.then.moves[0], then: below }] } }],
        },
      },
    };
    const nested = { ...setup, line: uciLine(...d5), measure: { ...setup.measure, lines: below } };
    const both = writeSetups(lesson(), [reaching, nested], scores);
    const [, stored] = both.positions[keyAfter('e4', 'c6')].setup!.lines!.moves;
    expect(stored.then).toEqual({ moves: [{ uci: uci(...d5) }] });
    expect(both.positions[keyAfter(...d5)].setup?.lines).toEqual(below);
  });
});
