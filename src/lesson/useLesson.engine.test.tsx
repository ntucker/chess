// Practice runs are in useLesson.test.tsx, which stubs Data Client out.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Controller, DataProvider, getDefaultManagers, useController } from '@data-client/react';
import { act, useReducer } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';
import { SKETCH_DEPTH } from '@/evaluation/evaluation';
import { gameReducer, startGame } from '@/game/game';
import { AnalysisManager, movesSearch } from '@/resources/analysis';
import { LessonIndexContext } from '@/resources/lesson';
import { giveUp, storeAnalysis } from '@/resources/analysis.fixture';
import { listing, partial } from '@/review/review.fixture';
import { searched, searchedAs } from '@/stockfish/engine.fixture';

import { ADVANCE, SAMPLE, uciLine } from './lesson.fixture';
import { FIXTURE_INDEX } from './openings.fixture';
import { initialScreen, screenReducer } from './screen';
import { useLesson } from './useLesson';
import { previewedCandidate } from './view';

// Every position Stockfish is asked to search, by the moves before it; none answers.
jest.mock('@/stockfish/engine', () => jest.requireActual('@/stockfish/engine.fixture'));
// Patricia's engine is made at import from the engine module, mocked above without its factory.
jest.mock('@/patricia/engine', () => ({ patricia: {} }));
// Maia runs in Android's web view, which Jest doesn't have; it's only warmed up here, since
// with auto play off nobody replies.
jest.mock('@/maia/engine', () => ({ maiaMove: () => new Promise(() => {}) }));
jest.mock('@/engine/demand', () => ({ useNeedsStockfish: () => {} }));
jest.mock('@/settings/SettingsProvider', () => {
  const { DEFAULT_SETTINGS } =
    jest.requireActual<typeof import('@/settings/settings')>('@/settings/settings');
  const settings = { ...DEFAULT_SETTINGS, auto: false };
  return jest
    .requireActual<typeof import('./useLesson.fixture')>('./useLesson.fixture')
    .settingsProvider(() => settings);
});

// After Black's book move, so the move labels search neither position.
const LINE = uciLine('e4', 'c6');
const POSITION = LINE.join(' ');

let root: Root | undefined;
const managers = () => [new AnalysisManager(), ...getDefaultManagers()];
const controllers: Controller[] = [];
const renders: ReturnType<typeof useLesson>[] = [];
const lesson = () => renders.at(-1)!;

function Lesson({ moves }: { readonly moves: readonly string[] }) {
  controllers.push(useController());
  renders.push(
    useLesson(
      SAMPLE,
      useReducer(gameReducer, moves, startGame),
      useReducer(screenReducer, initialScreen),
      { pending: false },
    ),
  );
  return null;
}

const render = (moves: readonly string[], inFront = true) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <DataProvider managers={managers}>
        <LessonIndexContext value={FIXTURE_INDEX}>
          <InFront value={inFront}>
            <Lesson moves={moves} />
          </InFront>
        </LessonIndexContext>
      </DataProvider>,
    );
  });

const analysisOf = (lines: [string, number][], final: boolean, depth: number) =>
  final ? listing(...lines) : partial(depth, ...lines);

/** Stores Stockfish's analysis of the position after `line`: its moves and White's expected score after each. */
const store = (line: readonly string[], lines: [string, number][], final = true, depth = 18) =>
  storeAnalysis(controllers[0], line, analysisOf(lines, final, depth));

/** `store`, for the search of only the moves of `lines`. */
const storeOnly = (line: readonly string[], lines: [string, number][], final = true, depth = 18) =>
  storeAnalysis(
    controllers[0],
    line,
    analysisOf(lines, final, depth),
    movesSearch(lines.map(([uci]) => uci)),
  );

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  searched.length = 0;
  controllers.length = 0;
  renders.length = 0;
});

describe("useLesson's Stockfish best move", () => {
  it("asks Stockfish about the board's position in Explore", async () => {
    await render(LINE);
    expect(searched).toEqual([POSITION]);
  });

  it('asks nothing while another screen is in front, nor in Practice', async () => {
    await render(LINE, false);
    expect(searched).toEqual([]);
    await act(async () => lesson().chooseMode('practice'));
    await render(LINE);
    expect(searched).toEqual([]);
  });

  it("hands Stockfish's best move to the guidance", async () => {
    const line = uciLine(...ADVANCE);
    await render(line);
    expect(lesson().guidance.best).toBeUndefined();
    // Its first line's move, outside the guide, once the search is final.
    await store(line, [['g8f6', 0.5]], false);
    expect(lesson().guidance.best).toBeUndefined();
    await store(line, [['g8f6', 0.5]]);
    expect(lesson().guidance.best).toBe('g8f6');
  });

  it('keeps showing the best move it had behind another screen', async () => {
    const line = uciLine(...ADVANCE);
    await render(line);
    await store(line, [['g8f6', 0.5]]);
    await render(line, false);
    expect(lesson().guidance.best).toBe('g8f6');
  });

  it('lists the top three only past the guide, from the same analysis', async () => {
    const line = uciLine(...ADVANCE, 'a6');
    await render(line);
    // One search of the board's position, beside the one before for a6's label.
    expect(searched).toEqual([uciLine(...ADVANCE).join(' '), line.join(' ')]);
    await store(line, [
      ['c2c3', 0.6],
      ['g1f3', 0.58],
    ]);
    const { guidance } = lesson();
    expect(guidance.top.map(({ san }) => san)).toEqual(['c3', 'Nf3']);
    expect(guidance.best).toBe('c2c3');
    // Pointing at a row previews it, as a guide candidate's row does.
    await act(async () => lesson().pointRow('g1f3'));
    expect(previewedCandidate(lesson().guidance.preview)?.san).toBe('Nf3');
    // Inside the guide, its analysis gives the best move but lists nothing.
    await store(uciLine(...ADVANCE), [
      ['c8f5', 0.45],
      ['c6c5', 0.47],
    ]);
    await act(async () => lesson().game.goto(5));
    expect(lesson().guidance.top).toEqual([]);
    expect(lesson().guidance.best).toBeUndefined();
  });

  it("draws a clicked piece's top moves and hides the resting best move", async () => {
    const line = uciLine(...ADVANCE, 'a6');
    await render(line);
    await store(line, [
      ['c2c3', 0.6],
      ['g1f3', 0.58],
    ]);
    expect(lesson().guidance.best).toBe('c2c3');
    await act(async () => lesson().board.onPress?.('g1'));
    expect(lesson().guidance.drawnCandidates.map(({ san }) => san)).toEqual(['Nf3']);
    expect(lesson().guidance.best).toBeUndefined();
    // A piece with none of the top moves still hides the resting arrow.
    await act(async () => lesson().board.onPress?.('b1', 'g1'));
    expect(lesson().guidance.drawnCandidates).toEqual([]);
    expect(lesson().guidance.best).toBeUndefined();
    // Clicking an empty square lets the piece go, and the arrow returns.
    await act(async () => lesson().board.onPress?.('a3', 'b1'));
    expect(lesson().guidance.best).toBe('c2c3');
    expect(lesson().guidance.drawnCandidates).toEqual([]);
    // Pointing at a row previews it; leaving the panel brings the piece's moves back.
    await act(async () => lesson().board.onPress?.('g1'));
    await act(async () => lesson().pointRow('c2c3'));
    expect(previewedCandidate(lesson().guidance.preview)?.san).toBe('c3');
    await act(async () => lesson().leave());
    expect(lesson().guidance.drawnCandidates.map(({ san }) => san)).toEqual(['Nf3']);
    expect(lesson().guidance.best).toBeUndefined();
    // A drag that ends without a move lets it go.
    await act(async () => lesson().board.onDrag?.(null));
    expect(lesson().guidance.best).toBe('c2c3');
    // Clicking the selected piece again lets it go too, as the board does.
    await act(async () => lesson().board.onPress?.('g1'));
    expect(lesson().guidance.best).toBeUndefined();
    await act(async () => lesson().board.onPress?.('g1', 'g1'));
    expect(lesson().guidance.best).toBe('c2c3');
    expect(lesson().guidance.drawnCandidates).toEqual([]);
  });
});

describe("useLesson's verdicts on the candidates", () => {
  const line = uciLine(...ADVANCE);
  const after = (uci: string) => [...line, uci].join(' ');
  // White's e5, which the board shows, is labelled from the position before it.
  const labelE5 = () => store(line.slice(0, -1), [['e4e5', 0.5]]);
  const only = (...ucis: string[]) => searchedAs(line, ucis);
  // The searches the candidates' verdicts need, past the board's and the move labels' own.
  const judging = () => searched.filter((moves) => moves.startsWith(`${line.join(' ')} `));
  const verdicts = () =>
    Object.fromEntries(
      [...(lesson().guidance.verdicts ?? [])].map(([uci, { quality }]) => [uci, quality]),
    );

  const early = () =>
    [...(lesson().guidance.verdicts ?? [])].filter(([, v]) => v.provisional).map(([uci]) => uci);

  it('judges the candidates the search lists at once, and the others early, until where each leads', async () => {
    await render(line);
    await labelE5();
    // While the board's own search runs, the moves it lists are judged as it stands, and no
    // other search starts.
    await store(line, [['c8f5', 0.45]], false);
    expect(judging()).toEqual([]);
    expect(verdicts()).toEqual({ c8f5: 'best' });
    await store(line, [
      ['c8f5', 0.45],
      ['g8f6', 0.46],
    ]);
    expect(verdicts()).toEqual({ c8f5: 'best' });
    expect(judging()).toEqual([only('c6c5')]);
    // Judged as that search deepens, from a sketch on.
    await storeOnly(line, [['c6c5', 0.5]], false, SKETCH_DEPTH - 1);
    expect(verdicts()).toEqual({ c8f5: 'best' });
    await storeOnly(line, [['c6c5', 0.51]], false, SKETCH_DEPTH);
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'inaccuracy' });
    expect(judging()).toEqual([only('c6c5')]);
    await storeOnly(line, [['c6c5', 0.47]]);
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'good' });
    expect(early()).toEqual(['c6c5']);
    // Then it settles on the analysis its label reads once it is played.
    expect(judging()).toEqual([only('c6c5'), after('c6c5')]);
    await store([...line, 'c6c5'], [['d4c5', 0.52]]);
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'inaccuracy' });
    expect(early()).toEqual([]);
    // Every row is judged, and none is a mistake to answer: nothing more to search.
    expect(judging()).toEqual([only('c6c5'), after('c6c5')]);
  });

  it('judges every candidate the search leaves out in the same search', async () => {
    await render(line);
    await labelE5();
    await store(line, [['g8f6', 0.45]]);
    expect(judging()).toEqual([only('c6c5', 'c8f5')]);
    await storeOnly(line, [
      ['c8f5', 0.46],
      ['c6c5', 0.52],
    ]);
    expect(verdicts()).toEqual({ c8f5: 'good', c6c5: 'inaccuracy' });
  });

  it('searches a candidate that joins the list alone, and keeps the verdicts of the others', async () => {
    await render(line);
    await labelE5();
    await store(line, [['g8f6', 0.45]]);
    // c5 was judged with other moves, before the list had Bf5.
    await storeOnly(line, [
      ['c6c5', 0.47],
      ['e7e6', 0.48],
    ]);
    expect(verdicts()).toEqual({ c6c5: 'good' });
    expect(searched.at(-1)).toBe(only('c8f5'));
    await storeOnly(line, [['c8f5', 0.62]], false, SKETCH_DEPTH);
    expect(verdicts()).toEqual({ c8f5: 'mistake', c6c5: 'good' });
  });

  it('judges the candidates once the game is drawn by repetition', async () => {
    // The position after 1.e4 c6 for the third time: the draw's result lists no move.
    const back = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    const drawn = [...LINE, ...back, ...back];
    await render(drawn);
    await store(drawn.slice(0, -1), [['f6g8', 0.5]]);
    expect(searched.at(-1)).toBe(searchedAs(drawn, ['d2d4']));
    await storeOnly(drawn, [['d2d4', 0.5]]);
    expect(verdicts()).toEqual({ d2d4: 'best' });
  });

  it('searches where a candidate leads when the search of the rows gave up on a sketch', async () => {
    await render(line);
    await labelE5();
    await store(line, [['c8f5', 0.45]]);
    await storeOnly(line, [['c6c5', 0.46]], false, SKETCH_DEPTH);
    await giveUp(controllers[0], movesSearch(['c6c5']), line);
    expect(searched.at(-1)).toBe(after('c6c5'));
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'good' });
    await store([...line, 'c6c5'], [['d4c5', 0.52]]);
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'inaccuracy' });
  });

  it('searches where a mistake leads for its verdict and the reply that punishes it', async () => {
    await render(line);
    await labelE5();
    await store(line, [
      ['c8f5', 0.45],
      ['g8f6', 0.46],
    ]);
    await storeOnly(line, [['c6c5', 0.62]]);
    expect(searched.at(-1)).toBe(after('c6c5'));
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'mistake' });
    // From there it is a blunder, and dxc5 is White's only good reply.
    await store(
      [...line, 'c6c5'],
      [
        ['d4c5', 0.66],
        ['g1f3', 0.5],
      ],
    );
    expect(lesson().guidance.verdicts?.get('c6c5')).toMatchObject({
      quality: 'blunder',
      refutation: 'd4c5',
    });
  });

  it('judges a candidate the same whether or not the learner stepped into it before', async () => {
    await render(line);
    await labelE5();
    await store([...line, 'c6c5'], [['d4c5', 0.66]]);
    await store(line, [
      ['c8f5', 0.45],
      ['g8f6', 0.46],
    ]);
    // Judged by where it leads, as its label is, so no search of the rows starts or replaces that.
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'blunder' });
    expect(searched).not.toContain(only('c6c5'));
    await storeOnly(line, [['c6c5', 0.46]]);
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'blunder' });
  });

  it('judges from a sketch on', async () => {
    await render(line);
    await labelE5();
    await store(line, [['c8f5', 0.45]], false, SKETCH_DEPTH - 1);
    expect(verdicts()).toEqual({});
    await store(line, [['c8f5', 0.45]], false, SKETCH_DEPTH);
    expect(verdicts()).toEqual({ c8f5: 'best' });
  });

  it('keeps a verdict a deeper depth drops until the move is judged again', async () => {
    await render(line);
    await labelE5();
    await store(
      line,
      [
        ['c8f5', 0.45],
        ['c6c5', 0.5],
      ],
      false,
      SKETCH_DEPTH,
    );
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'good' });
    // A deeper depth lists another move in c5's place: c5 keeps its verdict, now provisional.
    await store(
      line,
      [
        ['c8f5', 0.45],
        ['g8f6', 0.46],
      ],
      false,
    );
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'good' });
    expect(early()).toEqual(['c6c5']);
    // The search of the rows left out judges it again.
    await store(line, [
      ['c8f5', 0.45],
      ['g8f6', 0.46],
    ]);
    expect(searched.at(-1)).toBe(only('c6c5'));
    await storeOnly(line, [['c6c5', 0.62]]);
    expect(verdicts()).toEqual({ c8f5: 'best', c6c5: 'mistake' });
  });

  it('waits for the label of the move the board shows', async () => {
    await render(line);
    await store(line, [['g8f6', 0.45]]);
    expect(judging()).toEqual([]);
    await labelE5();
    expect(searched.at(-1)).toBe(only('c6c5', 'c8f5'));
  });

  it('judges the candidates when the search before the shown move gave up', async () => {
    await render(line);
    await store(line, [['g8f6', 0.45]]);
    await giveUp(controllers[0], 'stockfish', line.slice(0, -1));
    expect(searched.at(-1)).toBe(only('c6c5', 'c8f5'));
  });

  it('searches where each candidate leads once the search of them all gave up: the one pointed at first, unless one has started', async () => {
    await render(line);
    await labelE5();
    await store(line, [['g8f6', 0.45]]);
    await giveUp(controllers[0], movesSearch(['c8f5', 'c6c5']), line);
    expect(searched.at(-1)).toBe(after('c8f5'));
    await act(async () => lesson().pointRow('c6c5'));
    expect(searched.at(-1)).toBe(after('c6c5'));
    // A search with a depth in runs on while the learner points elsewhere.
    await store([...line, 'c6c5'], [['d4c5', 0.6]], false);
    await act(async () => lesson().pointRow('c8f5'));
    expect(searched.at(-1)).toBe(after('c6c5'));
  });

  it('passes over a candidate whose search gave up, to judge the rest', async () => {
    await render(line);
    await labelE5();
    await store(line, [['g8f6', 0.45]]);
    await giveUp(controllers[0], movesSearch(['c8f5', 'c6c5']), line);
    expect(searched.at(-1)).toBe(after('c8f5'));
    await giveUp(controllers[0], 'stockfish', [...line, 'c8f5']);
    expect(searched.at(-1)).toBe(after('c6c5'));
  });

  it('judges nothing in Practice', async () => {
    await render(line);
    await act(async () => lesson().chooseMode('practice'));
    await store(line, [['g8f6', 0.45]]);
    expect(lesson().guidance.verdicts).toBeUndefined();
    expect(judging()).toEqual([]);
  });
});

describe("useLesson's move labels", () => {
  // Black's a6 is Stockfish's second move, 0.07 behind its first. Its h6
  // is unlisted, and the search after it rates it as well as the best, but
  // it can't be better than the list's last move, 0.06 behind.
  const LABELLED = uciLine(...ADVANCE, 'a6', 'c3', 'h6');
  const analyses = async () => {
    // Each other move is its position's first line.
    for (const ply of [0, 1, 2, 3, 4, 6])
      await store(LABELLED.slice(0, ply), [[LABELLED[ply], 0.5]]);
    await store(LABELLED.slice(0, 5), [
      ['c8f5', 0.4],
      ['a7a6', 0.47],
      ['c6c5', 0.48],
    ]);
    await store(LABELLED.slice(0, 7), [
      ['c8f5', 0.4],
      ['e7e6', 0.42],
      ['b7b5', 0.46],
    ]);
    await store(LABELLED, [['g1f3', 0.4]]);
  };

  it('labels the same game the same in Explore, in Practice, and stepping back', async () => {
    await render(LABELLED);
    await analyses();
    const explore = lesson().game.qualities;
    expect(explore.slice(5)).toEqual(['inaccuracy', 'best', 'inaccuracy']);
    await act(async () => lesson().chooseMode('practice'));
    expect(lesson().game.qualities).toEqual(explore);
    await act(async () => lesson().game.goto(3));
    expect(lesson().game.qualities).toEqual(explore);
  });

  it("labels a move from its own searches, not the one that judges the list's rows", async () => {
    await render(LABELLED);
    await analyses();
    const { qualities } = lesson().game;
    await storeOnly(LABELLED.slice(0, 7), [['h7h6', 0.9]]);
    expect(lesson().game.qualities).toEqual(qualities);
  });

  it('labels nothing from a search that is still deepening', async () => {
    await render(LABELLED);
    await store(
      LABELLED.slice(0, 5),
      [
        ['c8f5', 0.4],
        ['a7a6', 0.47],
      ],
      false,
    );
    expect(lesson().game.qualities[5]).toBeUndefined();
    await store(LABELLED.slice(0, 5), [
      ['c8f5', 0.4],
      ['a7a6', 0.47],
    ]);
    expect(lesson().game.qualities[5]).toBe('inaccuracy');
  });
});
