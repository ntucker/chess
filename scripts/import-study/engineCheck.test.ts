import { describe, expect, it } from '@jest/globals';

import { type FinalAnalysis, settledAnalysis as scored } from '@/evaluation/evaluation';
import type { Lesson } from '@/lesson/lesson';
import { keyAfter, uci } from '@/lesson/lesson.fixture';

import { at, testLesson } from './fixture';
import { engineCheck, fillBook } from './engineCheck';

/** Black's lesson: 1.d4 d5 (book) or 1...e5 (book, but loses a pawn), then 2.dxe5 Nc6 (book). */
const LESSON = testLesson({
  [keyAfter()]: at([{ uci: uci('d4') }]),
  [keyAfter('d4')]: at([
    {
      uci: uci('d4', 'd5'),
      book: true,
      notes: [
        {
          text: 'Black is winning here.',
          ideas: [{ type: 'evaluation', value: 'blackWinning' }],
        },
        { text: 'Black claims the centre.' },
      ],
    },
    { uci: uci('d4', 'e5'), book: true },
  ]),
  [keyAfter('d4', 'd5')]: at(
    [{ uci: uci('d4', 'd5', 'c4'), mistake: { verdict: 'blackClearly' } }],
    [
      {
        text: 'Pushing c4 falls for a trap.',
        ideas: [{ type: 'mistake', move: uci('d4', 'd5', 'c4') }],
      },
    ],
  ),
  [keyAfter('d4', 'e5')]: at([{ uci: uci('d4', 'e5', 'dxe5') }]),
  [keyAfter('d4', 'e5', 'dxe5')]: at([{ uci: uci('d4', 'e5', 'dxe5', 'Nc6'), book: true }]),
});

/** `LESSON` with 1...c5 beside 1...e5, and no 1...d5. */
const WITH_C5 = testLesson({
  ...Object.fromEntries(
    Object.entries(LESSON.positions).filter(([key]) => key !== keyAfter('d4', 'd5')),
  ),
  [keyAfter('d4')]: at([{ uci: uci('d4', 'e5'), book: true }, { uci: uci('d4', 'c5') }]),
});

/** About even everywhere but after 1...e5, where White is a pawn and a half up. */
const evaluate = async (_line: readonly string[], key: string): Promise<FinalAnalysis> =>
  key === keyAfter('d4', 'e5') || key === keyAfter('d4', 'e5', 'dxe5')
    ? scored({ score: 0.64, pawns: 1.5 })
    : scored({ score: 0.52, pawns: 0.2 });

/** `LESSON` with White's 2.dxe5 marked a mistake, which makes 1...e5 a trappy side move beside 1...d5. */
const TRAPPY = testLesson({
  ...LESSON.positions,
  [keyAfter('d4', 'e5')]: at([
    { uci: uci('d4', 'e5', 'dxe5'), mistake: { verdict: 'blackClearly' } },
  ]),
});

/** `evaluate`, but 2.dxe5 gives Black a pawn and a half back: a mistake, so its mark stays. */
const punished = async (line: readonly string[], key: string): Promise<FinalAnalysis> =>
  key === keyAfter('d4', 'e5', 'dxe5') || key === keyAfter('d4', 'e5', 'dxe5', 'Nc6')
    ? scored({ score: 0.36, pawns: -1.5 })
    : evaluate(line, key);

describe('engineCheck', () => {
  it('unbooks a move the engine calls a mistake, and the book moves only it reached', async () => {
    const { lesson, report } = await engineCheck(LESSON, evaluate);
    const moves = lesson.positions[keyAfter('d4')].moves;
    expect(moves.map(({ uci, book }) => [uci, book])).toEqual([
      ['d7d5', true],
      ['e7e5', undefined],
    ]);
    expect(lesson.positions[keyAfter('d4', 'e5', 'dxe5')].moves[0].book).toBeUndefined();
    expect(report.unbooked).toEqual([{ line: '1.d4', move: 'e5', quality: 'mistake' }]);
    expect(report.unreachable).toEqual([{ line: '1.d4 e5 2.dxe5', move: 'Nc6' }]);
  });

  it("drops an opportunity's mark with the book flag it unbooks", async () => {
    const found = (move: Lesson['positions'][string]['moves'][number]) =>
      move.book ? { ...move, found: true } : move;
    const marked: Lesson = {
      ...LESSON,
      positions: Object.fromEntries(
        Object.entries(LESSON.positions).map(([key, position]) => [
          key,
          { ...position, moves: position.moves.map(found) },
        ]),
      ),
    };
    const { lesson } = await engineCheck(marked, evaluate);
    const pick = ({ uci, book, found }: Lesson['positions'][string]['moves'][number]) => ({
      uci,
      book,
      found,
    });
    // 1...e5, overruled, and 2...Nc6, which only it reached, lose both; 1...d5 keeps both.
    expect(lesson.positions[keyAfter('d4')].moves.map(pick)).toEqual([
      { uci: 'd7d5', book: true, found: true },
      { uci: 'e7e5', book: undefined, found: undefined },
    ]);
    expect(pick(lesson.positions[keyAfter('d4', 'e5', 'dxe5')].moves[0])).toMatchObject({
      book: undefined,
      found: undefined,
    });
  });

  it('judges a trap the quick search calls no error by the deeper one', async () => {
    // The quick search calls 2.c4 best; the deeper one sees Black take over.
    const deeper = async (line: readonly string[], key: string): Promise<FinalAnalysis> =>
      key === keyAfter('d4', 'd5', 'c4')
        ? scored({ score: 0.3, pawns: -1.2 })
        : evaluate(line, key);
    const quick = await engineCheck(LESSON, evaluate);
    expect(quick.report.marks).toEqual([
      { mark: `${keyAfter('d4', 'd5')} c2c4`, reason: 'is best' },
    ]);
    const deep = await engineCheck(LESSON, evaluate, { deeper });
    expect(deep.report.dropped.map(({ text }) => text)).not.toContain('mistake c4');
    expect(deep.lesson.positions[keyAfter('d4', 'd5')].moves[0].mistake).toBeDefined();
  });

  it("keeps a trap the engine confirms with the engine's verdict, where the guide's was wrong", async () => {
    // The guide calls the position after 2.c4? level; the engine sees Black a pawn and a half up.
    const level = testLesson({
      ...LESSON.positions,
      [keyAfter('d4', 'd5')]: at([{ uci: uci('d4', 'd5', 'c4'), mistake: { verdict: 'equal' } }]),
    });
    const c4Loses = async (line: readonly string[], key: string) =>
      key === keyAfter('d4', 'd5', 'c4')
        ? scored({ score: 0.36, pawns: -1.5 })
        : evaluate(line, key);
    const { lesson, report } = await engineCheck(level, c4Loses);
    expect(lesson.positions[keyAfter('d4', 'd5')].moves[0].mistake).toEqual({
      verdict: 'blackClearly',
    });
    expect(report.marks).toEqual([]);
    expect(report.verdicts).toEqual([
      {
        mark: `${keyAfter('d4', 'd5')} c2c4`,
        moves: ['d2d4', 'd7d5', 'c2c4'],
        said: 'equal',
        engine: 'blackClearly',
        notes: [],
      },
    ]);
  });

  it("keeps a trap on the learner's own error with the engine's verdict", async () => {
    // 1...e5? is written as level; the engine has White a pawn and a half up after 2.dxe5.
    const level = testLesson({
      ...LESSON.positions,
      [keyAfter('d4')]: at([
        { uci: uci('d4', 'd5'), book: true },
        {
          uci: uci('d4', 'e5'),
          mistake: { verdict: 'equal', line: [uci('d4', 'e5', 'dxe5')] },
        },
      ]),
    });
    const { lesson, report } = await engineCheck(level, async (line, key) =>
      key === keyAfter('d4') ? scored({ score: 0.48, pawns: 0 }) : evaluate(line, key),
    );
    expect(lesson.positions[keyAfter('d4')].moves[1].mistake).toEqual({
      verdict: 'whiteClearly',
      line: [uci('d4', 'e5', 'dxe5')],
    });
    expect(report.verdicts.map(({ said, engine }) => [said, engine])).toEqual([
      ['equal', 'whiteClearly'],
    ]);
  });

  it("drops a note naming a corrected trap whose words repeat the guide's side, keeping the others", async () => {
    const names = (text: string) => ({
      text,
      ideas: [{ type: 'mistake' as const, move: uci('d4', 'd5', 'c4') }],
    });
    const level = testLesson({
      ...LESSON.positions,
      [keyAfter('d4', 'd5')]: at(
        [{ uci: uci('d4', 'd5', 'c4'), mistake: { verdict: 'equal' } }],
        [
          names('After 2.c4? the position is equal.'),
          names('2.c4? and Black is clearly better.'),
          names('White is slightly better, but 2.c4? hands it back.'),
        ],
      ),
    });
    const { lesson, report } = await engineCheck(level, async (line, key) =>
      key === keyAfter('d4', 'd5', 'c4')
        ? scored({ score: 0.36, pawns: -1.5 })
        : evaluate(line, key),
    );
    // The third states White's edge before the mistake, not the guide's side of the trap.
    expect(lesson.positions[keyAfter('d4', 'd5')].notes?.map(({ text }) => text)).toEqual([
      '2.c4? and Black is clearly better.',
      'White is slightly better, but 2.c4? hands it back.',
    ]);
    expect(report.verdicts[0].notes).toEqual([
      { text: '2.c4? and Black is clearly better.', went: false },
      { text: 'White is slightly better, but 2.c4? hands it back.', went: false },
      { text: 'After 2.c4? the position is equal.', went: true },
    ]);
    expect(report.dropped).toContainEqual({
      line: '1.d4 d5',
      text: 'After 2.c4? the position is equal.',
      reason: "repeats the guide's equal, engine blackClearly",
    });
  });

  it("drops a trap's mark where the engine has the side that erred ahead at its end", async () => {
    // 2.c4 costs White, but the guide's line ends with White a pawn and a half up.
    const level = testLesson({
      ...LESSON.positions,
      [keyAfter('d4', 'd5')]: at([
        {
          uci: uci('d4', 'd5', 'c4'),
          mistake: { verdict: 'blackClearly', line: [uci('d4', 'd5', 'c4', 'e6')] },
        },
      ]),
    });
    const scores: Partial<Record<string, FinalAnalysis>> = {
      [keyAfter('d4', 'd5', 'c4')]: scored({ score: 0.36, pawns: -1.5 }),
      [keyAfter('d4', 'd5', 'c4', 'e6')]: scored({ score: 0.64, pawns: 1.5 }),
    };
    const { report } = await engineCheck(
      level,
      async (line, key) => scores[key] ?? evaluate(line, key),
    );
    expect(report.marks).toEqual([
      {
        mark: `${keyAfter('d4', 'd5')} c2c4`,
        reason: 'ends blackClearly, engine +1.50, the side that erred ahead',
      },
    ]);
    expect(report.verdicts).toEqual([]);
  });

  it("drops a trap's mark where its line ends level, saying neither side is ahead", async () => {
    const level = testLesson({
      ...LESSON.positions,
      [keyAfter('d4', 'd5')]: at([
        {
          uci: uci('d4', 'd5', 'c4'),
          mistake: { verdict: 'blackWinning', line: [uci('d4', 'd5', 'c4', 'e6')] },
        },
      ]),
    });
    const { report } = await engineCheck(level, async (line, key) =>
      key === keyAfter('d4', 'd5', 'c4')
        ? scored({ score: 0.36, pawns: -1.5 })
        : evaluate(line, key),
    );
    expect(report.marks).toEqual([
      {
        mark: `${keyAfter('d4', 'd5')} c2c4`,
        reason: 'ends blackWinning, engine +0.20, neither side ahead',
      },
    ]);
  });

  it("drops a trap's mark where the engine calls its move only an inaccuracy", async () => {
    // 2.c4 gives away a little, and the guide's "equal" is far from Black's edge at the end.
    const level = testLesson({
      ...LESSON.positions,
      [keyAfter('d4', 'd5')]: at([{ uci: uci('d4', 'd5', 'c4'), mistake: { verdict: 'equal' } }]),
    });
    const scores: Partial<Record<string, FinalAnalysis>> = {
      [keyAfter('d4', 'd5')]: scored({ score: 0.48, pawns: -1.5 }),
      [keyAfter('d4', 'd5', 'c4')]: scored({ score: 0.42, pawns: -1.5 }),
    };
    const { report } = await engineCheck(
      level,
      async (line, key) => scores[key] ?? evaluate(line, key),
    );
    expect(report.marks).toEqual([
      {
        mark: `${keyAfter('d4', 'd5')} c2c4`,
        reason: 'is only inaccuracy, ends equal, engine -1.50',
      },
    ]);
    expect(report.verdicts).toEqual([]);
  });

  it('keeps a side move on the way to a trap, beside a book move the engine keeps', async () => {
    const { lesson, report } = await engineCheck(TRAPPY, punished);
    const e5 = lesson.positions[keyAfter('d4')].moves[1];
    expect(e5.book).toBe(true);
    expect(e5.notes?.[0].text).toMatch(/^Stockfish calls this a mistake/);
    expect(report.gambits).toEqual([{ line: '1.d4', move: 'e5', evaluation: '+1.50' }]);
    expect(report.unbooked).toEqual([]);
  });

  it('unbooks a side move on the way to a trap when no book move beside it stays', async () => {
    const bothLose = async (line: readonly string[], key: string) =>
      key === keyAfter('d4', 'd5') ? scored({ score: 0.64, pawns: 1.5 }) : punished(line, key);
    const { report } = await engineCheck(TRAPPY, bothLose);
    expect(report.unbooked).toContainEqual({ line: '1.d4', move: 'e5', quality: 'mistake' });
    expect(report.gambits).toEqual([]);
  });

  it('unbooks a side move whose only trap lies behind a move the learner is not taught', async () => {
    // The trap, 3.exd6, follows 2...d6, which the guide shows but doesn't recommend.
    const behindSideLine = testLesson({
      ...LESSON.positions,
      [keyAfter('d4', 'e5', 'dxe5')]: at([
        { uci: uci('d4', 'e5', 'dxe5', 'Nc6'), book: true },
        { uci: uci('d4', 'e5', 'dxe5', 'd6') },
      ]),
      [keyAfter('d4', 'e5', 'dxe5', 'd6')]: at([
        { uci: uci('d4', 'e5', 'dxe5', 'd6', 'exd6'), mistake: { verdict: 'blackClearly' } },
      ]),
    });
    const exd6Loses = async (line: readonly string[], key: string) =>
      key === keyAfter('d4', 'e5', 'dxe5', 'd6', 'exd6')
        ? scored({ score: 0.36, pawns: -1.5 })
        : evaluate(line, key);
    const { report } = await engineCheck(behindSideLine, exd6Loses);
    // Only the fixture's 2.c4, which this engine calls best, loses its mark.
    expect(report.marks.map(({ mark }) => mark)).toEqual([`${keyAfter('d4', 'd5')} c2c4`]);
    expect(report.unbooked).toContainEqual({ line: '1.d4', move: 'e5', quality: 'mistake' });
    expect(report.gambits).toEqual([]);
  });

  it('unbooks a side move whose trap the kept book move beside it reaches too', async () => {
    // 1...Nf6 2.c4 e6 and 1...e6 2.c4 Nf6 meet where 3.Nc3 is marked a mistake.
    const meet = keyAfter('d4', 'Nf6', 'c4', 'e6');
    const transposing = testLesson({
      [keyAfter()]: at([{ uci: uci('d4') }]),
      [keyAfter('d4')]: at([
        { uci: uci('d4', 'Nf6'), book: true },
        { uci: uci('d4', 'e6'), book: true },
      ]),
      [keyAfter('d4', 'Nf6')]: at([{ uci: uci('d4', 'Nf6', 'c4') }]),
      [keyAfter('d4', 'Nf6', 'c4')]: at([{ uci: uci('d4', 'Nf6', 'c4', 'e6'), book: true }]),
      [keyAfter('d4', 'e6')]: at([{ uci: uci('d4', 'e6', 'c4') }]),
      [keyAfter('d4', 'e6', 'c4')]: at([{ uci: uci('d4', 'e6', 'c4', 'Nf6'), book: true }]),
      [meet]: at([
        { uci: uci('d4', 'Nf6', 'c4', 'e6', 'Nc3'), mistake: { verdict: 'blackClearly' } },
      ]),
    });
    const scores: Partial<Record<string, FinalAnalysis>> = {
      [keyAfter('d4', 'e6')]: scored({ score: 0.64, pawns: 1.5 }),
      [keyAfter('d4', 'e6', 'c4')]: scored({ score: 0.64, pawns: 1.5 }),
      [keyAfter('d4', 'Nf6', 'c4', 'e6', 'Nc3')]: scored({ score: 0.36, pawns: -1.5 }),
    };
    const { report } = await engineCheck(
      transposing,
      async (line, key) => scores[key] ?? scored({ score: 0.52, pawns: 0.2 }),
    );
    expect(report.marks).toEqual([]);
    expect(report.unbooked).toContainEqual({ line: '1.d4', move: 'e6', quality: 'mistake' });
    expect(report.gambits).toEqual([]);
  });

  it("judges the moves on a trap's line by the deeper search", async () => {
    // The quick search misses why 2...Nc6 is fine; the deeper one sees Black a pawn and a half up.
    const missesIt = async (line: readonly string[], key: string) =>
      key === keyAfter('d4', 'e5', 'dxe5', 'Nc6')
        ? scored({ score: 0.75, pawns: 2.5 })
        : punished(line, key);
    const quick = await engineCheck(TRAPPY, missesIt);
    expect(quick.report.unbooked).toContainEqual({
      line: '1.d4 e5 2.dxe5',
      move: 'Nc6',
      quality: 'blunder',
    });
    const deep = await engineCheck(TRAPPY, missesIt, { deeper: punished });
    expect(deep.lesson.positions[keyAfter('d4', 'e5', 'dxe5')].moves[0].book).toBe(true);
    expect(deep.report.gambits).toEqual([{ line: '1.d4', move: 'e5', evaluation: '+1.50' }]);
  });

  it("judges the notes on a move into a trap's line by the deeper search", async () => {
    // The quick search agrees White is clearly better after 1...e5; the deeper one calls it level.
    const noted = testLesson({
      ...TRAPPY.positions,
      [keyAfter('d4')]: at([
        LESSON.positions[keyAfter('d4')].moves[0],
        {
          uci: uci('d4', 'e5'),
          book: true,
          notes: [
            {
              text: 'White is clearly better.',
              ideas: [{ type: 'evaluation', value: 'whiteClearly' }],
            },
          ],
        },
      ]),
    });
    const level = async (line: readonly string[], key: string) =>
      key === keyAfter('d4', 'e5') ? scored({ score: 0.52, pawns: 0.2 }) : punished(line, key);
    const texts = (lesson: Lesson) =>
      lesson.positions[keyAfter('d4')].moves[1].notes?.map(({ text }) => text);
    const quick = await engineCheck(noted, punished);
    expect(texts(quick.lesson)).toContain('White is clearly better.');
    const deep = await engineCheck(noted, punished, { deeper: level });
    expect(texts(deep.lesson)).not.toContain('White is clearly better.');
  });

  it("picks again by the deeper search where it overrules a book move on a trap's line", async () => {
    // The trap's line goes 2.dxe5 Qe7. The quick search likes 2...Nc6 best; the deeper one sees it lose.
    const twoMoves = testLesson({
      ...TRAPPY.positions,
      [keyAfter('d4', 'e5')]: at([
        {
          uci: uci('d4', 'e5', 'dxe5'),
          mistake: { verdict: 'blackClearly', line: [uci('d4', 'e5', 'dxe5', 'Qe7')] },
        },
      ]),
      [keyAfter('d4', 'e5', 'dxe5')]: at([
        { uci: uci('d4', 'e5', 'dxe5', 'Nc6'), book: true },
        { uci: uci('d4', 'e5', 'dxe5', 'Qe7') },
      ]),
    });
    const nc6Scores =
      (nc6: FinalAnalysis) =>
      async (line: readonly string[], key: string): Promise<FinalAnalysis> =>
        ({
          [keyAfter('d4', 'e5', 'dxe5', 'Nc6')]: nc6,
          [keyAfter('d4', 'e5', 'dxe5', 'Qe7')]: scored({ score: 0.36, pawns: -1.5 }),
        })[key] ?? punished(line, key);
    const quick = nc6Scores(scored({ score: 0.3, pawns: -2 }));
    const deeper = nc6Scores(scored({ score: 0.8, pawns: 3 }));
    const { lesson, report } = await engineCheck(twoMoves, quick, { deeper });
    const after = lesson.positions[keyAfter('d4', 'e5', 'dxe5')].moves;
    expect(after.filter(({ book }) => book).map(({ uci }) => uci)).toEqual(['d8e7']);
    expect(report.refilled.filled.map(({ move }) => move)).toEqual(['Qe7']);
  });

  it('unbooks a side move whose only trap lies behind a book move the engine unbooks', async () => {
    // 3.Nf3 is marked, but 2...Nc6 before it loses, so 1...e5 no longer leads to a trap.
    const behindBlunder = testLesson({
      ...LESSON.positions,
      [keyAfter('d4', 'e5', 'dxe5', 'Nc6')]: at([
        { uci: uci('d4', 'e5', 'dxe5', 'Nc6', 'Nf3'), mistake: { verdict: 'blackClearly' } },
      ]),
    });
    const scores: Partial<Record<string, FinalAnalysis>> = {
      [keyAfter('d4', 'e5', 'dxe5', 'Nc6')]: scored({ score: 0.85, pawns: 4 }),
      [keyAfter('d4', 'e5', 'dxe5', 'Nc6', 'Nf3')]: scored({ score: 0.36, pawns: -1.5 }),
    };
    const nc6Loses = async (line: readonly string[], key: string) =>
      scores[key] ?? evaluate(line, key);
    const { report } = await engineCheck(behindBlunder, nc6Loses);
    expect(report.unbooked).toEqual([
      { line: '1.d4', move: 'e5', quality: 'mistake' },
      { line: '1.d4 e5 2.dxe5', move: 'Nc6', quality: 'blunder' },
    ]);
    expect(report.gambits).toEqual([]);
  });

  it('unbooks a side move whose trap lies behind a repeated position, once the move there goes', async () => {
    // 2...Ng8 3.Ng1 repeats the position after 1.d4, whose 1...Nf6 leads to the marked 2.Nf3.
    // 1...Nf6 loses, so 2...Ng8 no longer leads to a trap.
    const repeating = testLesson({
      [keyAfter()]: at([{ uci: uci('d4') }]),
      [keyAfter('d4')]: at([
        { uci: uci('d4', 'd5'), book: true },
        { uci: uci('d4', 'Nf6'), book: true },
      ]),
      [keyAfter('d4', 'Nf6')]: at([
        { uci: uci('d4', 'Nf6', 'Nf3'), mistake: { verdict: 'blackClearly', line: [] } },
      ]),
      [keyAfter('d4', 'Nf6', 'Nf3')]: at([
        { uci: uci('d4', 'Nf6', 'Nf3', 'e6'), book: true },
        { uci: uci('d4', 'Nf6', 'Nf3', 'Ng8'), book: true },
      ]),
      [keyAfter('d4', 'Nf6', 'Nf3', 'Ng8')]: at([{ uci: uci('d4', 'Nf6', 'Nf3', 'Ng8', 'Ng1') }]),
    });
    const scores: Partial<Record<string, FinalAnalysis>> = {
      [keyAfter('d4', 'Nf6')]: scored({ score: 0.8, pawns: 3 }),
      [keyAfter('d4', 'Nf6', 'Nf3')]: scored({ score: 0.36, pawns: -1.5 }),
      [keyAfter('d4', 'Nf6', 'Nf3', 'e6')]: scored({ score: 0.36, pawns: -1.5 }),
    };
    const { report } = await engineCheck(
      repeating,
      async (line, key) => scores[key] ?? scored({ score: 0.52, pawns: 0.2 }),
    );
    expect(report.unbooked).toEqual([
      { line: '1.d4', move: 'Nf6', quality: 'blunder' },
      { line: '1.d4 Nf6 2.Nf3', move: 'Ng8', quality: 'mistake' },
    ]);
    expect(report.gambits).toEqual([]);
  });

  describe('in a gambit lesson', () => {
    it('keeps a mistake that leaves a playable position, saying what the engine thinks', async () => {
      const { lesson, report } = await engineCheck(LESSON, evaluate, { gambit: true });
      const e5 = lesson.positions[keyAfter('d4')].moves[1];
      expect(e5.book).toBe(true);
      expect(e5.notes).toEqual([
        {
          text: 'Stockfish calls this a mistake: you are about 1.5 pawns down. You play it for attack and traps.',
          ideas: [{ type: 'evaluation', value: 'whiteClearly' }],
        },
      ]);
      expect(lesson.positions[keyAfter('d4', 'e5', 'dxe5')].moves[0].book).toBe(true);
      expect(report.gambits).toEqual([{ line: '1.d4', move: 'e5', evaluation: '+1.50' }]);
      expect(report.unbooked).toEqual([]);
    });

    it('says the position is level, or that the learner is still ahead, when the engine does', async () => {
      // Black stands better after 1.d4, and 1...e5 gives away 0.12 of it.
      const noteAfter = async (before: number, after: { score: number; pawns: number }) => {
        const scores: Partial<Record<string, FinalAnalysis>> = {
          [keyAfter('d4')]: scored({ score: before, pawns: -2 }),
          [keyAfter('d4', 'd5')]: scored({ score: before, pawns: -2 }),
          [keyAfter('d4', 'e5')]: scored(after),
          [keyAfter('d4', 'e5', 'dxe5')]: scored(after),
        };
        const check = async (line: readonly string[], key: string) =>
          scores[key] ?? evaluate(line, key);
        const { lesson } = await engineCheck(LESSON, check, { gambit: true });
        return lesson.positions[keyAfter('d4')].moves[1].notes?.[0];
      };
      expect(await noteAfter(0.38, { score: 0.5, pawns: 0.1 })).toEqual({
        text: 'Stockfish calls this a mistake: the position is about level. You play it for attack and traps.',
        ideas: [{ type: 'evaluation', value: 'equal' }],
      });
      expect(await noteAfter(0.2, { score: 0.32, pawns: -1.2 })).toEqual({
        text: 'Stockfish calls this a mistake: you are still about 1.2 pawns up. You play it for attack and traps.',
        ideas: [{ type: 'evaluation', value: 'blackClearly' }],
      });
    });

    it('unbooks a mistake that leaves the learner under the floor', async () => {
      // White already stands better after 1.d4, and 1...e5 gives away another 0.12.
      const worse = async (line: readonly string[], key: string): Promise<FinalAnalysis> =>
        key === keyAfter('d4')
          ? scored({ score: 0.6, pawns: 0.9 })
          : key === keyAfter('d4', 'e5') || key === keyAfter('d4', 'e5', 'dxe5')
            ? scored({ score: 0.72, pawns: 2.2 })
            : evaluate(line, key);
      const { report } = await engineCheck(LESSON, worse, { gambit: true });
      expect(report.gambits).toEqual([]);
      expect(report.unbooked).toEqual([{ line: '1.d4', move: 'e5', quality: 'mistake' }]);
    });

    it('unbooks a blunder, even one that leaves a playable position', async () => {
      // Black stands well after 1.d4, and 1...e5 gives away 0.22 yet still leaves 0.38.
      const blunder = async (line: readonly string[], key: string): Promise<FinalAnalysis> =>
        key === keyAfter('d4') || key === keyAfter('d4', 'd5')
          ? scored({ score: 0.4, pawns: -0.7 })
          : key === keyAfter('d4', 'e5') || key === keyAfter('d4', 'e5', 'dxe5')
            ? scored({ score: 0.62, pawns: 1.3 })
            : evaluate(line, key);
      const { report } = await engineCheck(LESSON, blunder, { gambit: true });
      expect(report.gambits).toEqual([]);
      expect(report.unbooked).toEqual([{ line: '1.d4', move: 'e5', quality: 'blunder' }]);
    });
  });

  it("picks again among the guide's other moves where it overruled one, instead of ending the line", async () => {
    // 1...c5 is listed beside the overruled 1...e5: it is picked instead of the line ending.
    const { lesson, report } = await engineCheck(WITH_C5, evaluate);
    expect(report.cut).toEqual([]);
    expect(report.refilled).toEqual({
      filled: [{ line: '1.d4', move: 'c5', why: "Stockfish's best of the guide's moves" }],
      ended: [],
    });
    expect(lesson.positions[keyAfter('d4')].moves.find(({ book }) => book)?.uci).toBe(
      uci('d4', 'c5'),
    );
  });

  it("reports a line it ends after overruling all the guide's moves apart from cut lines", async () => {
    // 1...c5 loses too, and the engine names no move of its own.
    const losing = (line: readonly string[], key: string) =>
      key === keyAfter('d4', 'c5')
        ? Promise.resolve(scored({ score: 0.64, pawns: 1.5 }))
        : evaluate(line, key);
    const { report } = await engineCheck(WITH_C5, losing);
    expect(report.cut).toEqual([]);
    expect(report.refilled.filled).toEqual([]);
    expect(report.refilled.ended.map(({ line, moves }) => [line, moves])).toEqual([
      ['1.d4', ['e5', 'c5']],
    ]);
  });

  it('cuts a lone overruled move below another one', async () => {
    // 1...e5 and then 2...Nc6 are each the guide's only move, and both lose.
    const nested = {
      ...LESSON,
      positions: {
        [keyAfter()]: LESSON.positions[keyAfter()],
        [keyAfter('d4')]: at([{ uci: uci('d4', 'e5'), book: true }]),
        [keyAfter('d4', 'e5')]: LESSON.positions[keyAfter('d4', 'e5')],
        [keyAfter('d4', 'e5', 'dxe5')]: at([{ uci: uci('d4', 'e5', 'dxe5', 'Nc6'), book: true }]),
      },
    };
    const losing = async (_line: readonly string[], key: string): Promise<FinalAnalysis> =>
      key === keyAfter() || key === keyAfter('d4') || key === keyAfter('d4', 'e5', 'dxe5')
        ? scored({ score: 0.52, pawns: 0.2 })
        : scored({ score: 0.8, pawns: 4 });
    const { lesson, report } = await engineCheck(nested, losing);
    expect(Object.keys(lesson.positions)).toEqual([keyAfter()]);
    expect(report.unbooked.map(({ move }) => move)).toEqual(['e5', 'Nc6']);
    expect(report.cut).toEqual([{ line: '1.d4', moves: ['e5'], positions: 3 }]);
  });

  it('drops a note whose verdict the engine contradicts, and a mark whose move is no error, with the note naming it', async () => {
    const { lesson, report } = await engineCheck(LESSON, evaluate);
    expect(lesson.positions[keyAfter('d4')].moves[0].notes).toEqual([
      { text: 'Black claims the centre.' },
    ]);
    expect(lesson.positions[keyAfter('d4', 'd5')].notes).toBeUndefined();
    expect(lesson.positions[keyAfter('d4', 'd5')].moves[0].mistake).toBeUndefined();
    expect(report.dropped).toEqual([
      { line: '1.d4 d5', text: 'mistake c4', reason: 'is best' },
      {
        line: '1.d4 d5',
        text: 'Pushing c4 falls for a trap.',
        reason: 'names a mistake whose mark went',
      },
      {
        line: '1.d4 d5',
        text: 'Black is winning here.',
        reason: 'says blackWinning, engine +0.20',
      },
    ]);
  });

  it('reads a checkmate as won by the side that mated', async () => {
    // Checkmated, the engine answers mate 0: Black has won the position after 1...d5 here.
    const mated = async (): Promise<FinalAnalysis> => scored({ score: 0, pawns: 0, mate: 0 });
    const { lesson } = await engineCheck(LESSON, mated);
    expect(lesson.positions[keyAfter('d4')].moves[0].notes?.[0].text).toBe(
      'Black is winning here.',
    );
  });

  it('keeps a lesson the engine agrees with as it is', async () => {
    const even = async (): Promise<FinalAnalysis> => scored({ score: 0.52, pawns: 0.2 });
    const agreed = {
      ...LESSON,
      positions: {
        [keyAfter()]: LESSON.positions[keyAfter()],
        [keyAfter('d4')]: at([{ uci: uci('d4', 'd5'), book: true }]),
        [keyAfter('d4', 'd5')]: at([{ uci: uci('d4', 'd5', 'c4') }]),
      },
    };
    const { lesson, report } = await engineCheck(agreed, even);
    expect(lesson).toEqual(agreed);
    expect(report).toEqual({
      gambits: [],
      unbooked: [],
      unreachable: [],
      cut: [],
      dropped: [],
      marks: [],
      verdicts: [],
      refilled: { filled: [], ended: [] },
    });
  });
});

describe('fillBook', () => {
  /** `LESSON` with no book moves at all. */
  const unbooked: Lesson = {
    ...LESSON,
    positions: Object.fromEntries(
      Object.entries(LESSON.positions).map(([key, position]) => [
        key,
        { ...position, moves: position.moves.map(({ book: _book, ...move }) => move) },
      ]),
    ),
  };
  const books = (lesson: Lesson, ...sans: string[]) =>
    lesson.positions[keyAfter(...sans)].moves.map(({ uci, book }) => [uci, book]);

  it("books Stockfish's best of the guide's moves, then the guide's only move past it", async () => {
    const { lesson, report } = await fillBook(unbooked, evaluate);
    expect(books(lesson, 'd4')).toEqual([
      ['d7d5', true],
      ['e7e5', undefined],
    ]);
    // 1...e5 is no book move, so nothing past it is filled.
    expect(books(lesson, 'd4', 'e5', 'dxe5')).toEqual([['b8c6', undefined]]);
    expect(report.filled).toEqual([
      { line: '1.d4', move: 'd5', why: "Stockfish's best of the guide's moves" },
    ]);
  });

  it('books the move whose note calls it the main line, though the guide lists it later', async () => {
    const lesson = {
      ...unbooked,
      positions: {
        ...unbooked.positions,
        [keyAfter('d4')]: at([
          // It starts like a main-line note, but names another move.
          { uci: uci('d4', 'd5'), notes: [{ text: 'The main line is 2.c4, a gambit.' }] },
          { uci: uci('d4', 'Nf6'), notes: [{ text: 'This is the main line.' }] },
        ]),
      },
    };
    const even = async (): Promise<FinalAnalysis> => scored({ score: 0.52, pawns: 0.2 });
    const filled = await fillBook(lesson, even);
    expect(books(filled.lesson, 'd4')).toEqual([
      ['g8f6', true],
      ['d7d5', undefined],
    ]);
    expect(filled.report.filled).toEqual([
      { line: '1.d4', move: 'Nf6', why: 'called the main line' },
    ]);
  });

  it("books Stockfish's own move where it overrules every move the guide shows, keeping them", async () => {
    const warned = { uci: uci('d4', 'e5'), notes: [{ text: 'e5 just loses a pawn.' }] };
    const lesson = {
      ...unbooked,
      positions: { ...unbooked.positions, [keyAfter('d4')]: at([warned]) },
    };
    delete lesson.positions[keyAfter('d4', 'd5')];
    const naming = async (line: readonly string[], key: string) =>
      scored((await evaluate(line, key)).lines[0].evaluation, uci('d4', 'd5'));
    const filled = await fillBook(lesson, naming);
    expect(filled.lesson.positions[keyAfter('d4')].moves).toEqual([
      { uci: uci('d4', 'd5'), book: true },
      warned,
    ]);
    expect(filled.report).toEqual({
      filled: [
        {
          line: '1.d4',
          move: 'd5',
          why: "Stockfish's best: the engine overruled every guide move",
        },
      ],
      ended: [],
    });
  });

  it("books Stockfish's own move beside a marked mistake that is the learner's only move", async () => {
    const marked = { uci: uci('d4', 'e5'), mistake: { verdict: 'whiteClearly' as const } };
    const lesson = {
      ...unbooked,
      positions: { ...unbooked.positions, [keyAfter('d4')]: at([marked]) },
    };
    delete lesson.positions[keyAfter('d4', 'd5')];
    const naming = async (line: readonly string[], key: string) =>
      scored((await evaluate(line, key)).lines[0].evaluation, uci('d4', 'd5'));
    const filled = await fillBook(lesson, naming);
    expect(filled.lesson.positions[keyAfter('d4')].moves).toEqual([
      { uci: uci('d4', 'd5'), book: true },
      marked,
    ]);
  });

  it('ends the line where the engine overrules every move the guide shows and names none', async () => {
    const lesson = {
      ...unbooked,
      positions: { ...unbooked.positions, [keyAfter('d4')]: at([{ uci: uci('d4', 'e5') }]) },
    };
    delete lesson.positions[keyAfter('d4', 'd5')];
    const filled = await fillBook(lesson, evaluate);
    expect(Object.keys(filled.lesson.positions)).toEqual([keyAfter()]);
    expect(filled.report).toEqual({
      filled: [],
      ended: [{ line: '1.d4', moves: ['e5'], positions: 3 }],
    });
  });
});
