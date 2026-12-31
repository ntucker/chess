import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, type ReactElement, useReducer } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { gameReducer, startGame } from '@/game/game';
import { playedGuides, type SavedSetup } from '@/opportunity/saved';
import { LESSON_INDEX, LessonIndexContext } from '@/resources/lesson';
import { DEFAULT_SETTINGS } from '@/settings/settings';

import { type GameGuides, gameGuides } from './guides';
import type { Lesson as LessonFile, Uci } from './lesson';
import { keyAfter, readShippedLesson, readShippedShared, SAMPLE, uciLine } from './lesson.fixture';
import { guidePath } from './openings';
import { FIXTURE_INDEX, FIXTURE_LESSONS } from './openings.fixture';
import { HOLD_MS } from './peek';
import type { ModeState } from './practice';
import { initialScreen, screenReducer } from './screen';
import { WALK_MS } from './routeWalk';
import { useLesson } from './useLesson';
import { PLAYBACK_STEP_MS } from './usePlayback';
import { previewedCandidate } from './view';

// What useLesson reads besides the lesson and the game is stood in for
// (useLesson.fixture.ts; useLesson.engine.test.tsx covers Stockfish's best
// move): these tests are about the Practice run. With auto play off nobody
// replies.
type StandIns = typeof import('@/lesson/useLesson.fixture');
function mockStandIns() {
  return jest.requireActual<StandIns>('@/lesson/useLesson.fixture');
}
jest.mock('@/analysis/useMoveQualities', () => mockStandIns().moveQualities);
jest.mock('@/resources/analysis', () => mockStandIns().analysis);
/** The opponent useLesson warmed on each render; the latest last. */
const mockWarmed: unknown[] = [];
jest.mock('@/resources/opponent', () => ({
  ...mockStandIns().opponent,
  useWarmOpponent: (opponent: unknown) => mockWarmed.push(opponent),
}));
// Maia runs in Android's web view, which Jest doesn't have; nothing here asks it.
jest.mock('@/maia/engine', () => ({}));
jest.mock('@/engine/demand', () => mockStandIns().demand);
jest.mock('@/lichess/useLevelShares', () => ({ useLevelShares: () => undefined }));
jest.mock('@/resources/guesses', () => ({
  ...jest.requireActual<object>('@/resources/guesses'),
  useGuesses: () => undefined,
}));
const mockFetch = jest.fn(async (..._args: unknown[]) => {});
jest.mock('@data-client/react', () => mockStandIns().dataClient(() => ({ fetch: mockFetch })));
const mockSettings = { ...DEFAULT_SETTINGS, auto: false };
jest.mock('@/settings/SettingsProvider', () => mockStandIns().settingsProvider(() => mockSettings));

let root: Root | undefined;
/** What useLesson answered on each render; the latest last. */
const renders: (ReturnType<typeof useLesson> & { readonly modeState: ModeState })[] = [];
const lesson = () => renders[renders.length - 1];

function Lesson({
  start,
  pending = false,
  playedThrough = false,
  reducedMotion = false,
  of = SAMPLE,
  through,
}: {
  readonly start: readonly string[];
  readonly pending?: boolean;
  readonly playedThrough?: boolean;
  readonly reducedMotion?: boolean;
  readonly of?: LessonFile;
  /** The guides a game of these moves goes through: `of`'s alone without it. */
  readonly through?: (moves: readonly Uci[]) => GameGuides;
}) {
  const screen = useReducer(screenReducer, initialScreen);
  const store = useReducer(gameReducer, start, startGame);
  const shown = useLesson(of, store, screen, {
    pending,
    playedThrough,
    reducedMotion,
    guides: through?.(store[0].moves),
  });
  renders.push({ ...shown, modeState: screen[0].mode });
  return null;
}

/** `element` on the screen, reading the fixture index. */
const render = (element: ReactElement) =>
  root!.render(<LessonIndexContext value={FIXTURE_INDEX}>{element}</LessonIndexContext>);

/** The Caro-Kann sample (the learner plays Black) after `sans`, in Explore. */
const exploreAfter = (...sans: string[]) =>
  act(async () => {
    root = createRoot();
    render(<Lesson start={uciLine(...sans)} />);
  });

/** The same while the game waits on another lesson still loading. */
const loadingAfter = (...sans: string[]) =>
  act(async () => {
    root = createRoot();
    render(<Lesson start={uciLine(...sans)} pending />);
  });

/** That lesson arrives. */
const loaded = (...sans: string[]) => act(async () => render(<Lesson start={uciLine(...sans)} />));

/** The same, in Practice. */
async function practiceAfter(...sans: string[]) {
  await exploreAfter(...sans);
  await act(async () => lesson().chooseMode('practice'));
}

const clean = () => {
  const { modeState } = lesson();
  return modeState.mode === 'practice' && modeState.clean;
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  renders.length = 0;
  mockWarmed.length = 0;
  mockFetch.mockClear();
});

describe('useLesson replies', () => {
  afterEach(() => {
    mockSettings.auto = false;
  });

  it('replies with auto play on, except at the end of an imported game', async () => {
    mockSettings.auto = true;
    await exploreAfter('e4', 'c6', 'd4', 'd5');
    expect(lesson().game.replying).toBe(true);
    await act(async () => root?.unmount());
    await act(async () => {
      root = createRoot();
      render(<Lesson start={uciLine('e4', 'c6', 'd4', 'd5')} playedThrough />);
    });
    expect(lesson().game.replying).toBe(false);
  });
});

describe('useLesson opponent warm-up', () => {
  it('warms no opponent while the openings are picked, and the opponent after', async () => {
    const renderSlav = (...sans: string[]) =>
      act(async () => render(<Lesson start={uciLine(...sans)} of={FIXTURE_LESSONS.slav} />));
    root = createRoot();
    await renderSlav('d4', 'd5');
    expect(mockWarmed.length).toBeGreaterThan(0);
    expect(mockWarmed.every((opponent) => opponent === undefined)).toBe(true);
    await act(async () => root?.unmount());
    root = createRoot();
    await renderSlav('d4', 'd5', 'c4');
    expect(lesson().opponent).toBeDefined();
    expect(mockWarmed.at(-1)).toBe(lesson().opponent);
  });
});

describe('useLesson Practice run', () => {
  it.each([
    ['slav', ['d4', 'd5', 'c4']],
    ['anti-london', ['d4', 'd5', 'Bf4']],
    ['london', ['d4']],
  ] as const)("starts clean at %s's address, whose moves pick the opening", async (id, sans) => {
    await act(async () => {
      root = createRoot();
      render(<Lesson start={uciLine(...sans)} of={FIXTURE_LESSONS[id]} />);
    });
    await act(async () => lesson().chooseMode('practice'));
    expect(clean()).toBe(true);
  });

  it('keeps the run clean when another opening is picked on the shared moves', async () => {
    const slav = FIXTURE_LESSONS.slav;
    await act(async () => {
      root = createRoot();
      render(<Lesson start={uciLine('d4', 'd5', 'c4')} of={slav} />);
    });
    await act(async () => lesson().chooseMode('practice'));
    await act(async () => lesson().board.onMove('c7', 'c6'));
    expect(clean()).toBe(true);
    // Back on 1.d4 d5, 2.Bf4 picks the Anti-London: a choice, not a take-back.
    await act(async () => lesson().game.goto(2));
    await act(async () => lesson().board.onMove('c1', 'f4'));
    expect(lesson().game.moves).toEqual(uciLine('d4', 'd5', 'Bf4'));
    expect(clean()).toBe(true);
  });

  it.each([
    ["the learner's first move", ['e4', 'c6', 'd4']],
    ["the learner's first move, the line's last,", ['e4', 'c6']],
  ])('starts again when %s is played again', async (_, line) => {
    await practiceAfter(...line);
    expect(clean()).toBe(false);
    await act(async () => lesson().game.goto(1));
    await act(async () => lesson().board.onMove('c7', 'c6'));
    expect(lesson().game.moves).toEqual(uciLine('e4', 'c6'));
    expect(clean()).toBe(true);
  });

  it('counts a move the game refused as no move, even from a board stepped away from', async () => {
    await practiceAfter('e4', 'c6', 'd4');
    await act(async () => lesson().game.goto(1));
    // Both from the same render: the drop was made on the board at move 1.
    const { game, board } = lesson();
    await act(async () => {
      game.goto(3);
      board.onMove('c7', 'c6');
    });
    expect(lesson().game).toMatchObject({ moves: uciLine('e4', 'c6', 'd4'), ply: 3 });
    expect(clean()).toBe(false);
  });

  it('counts a move where the game played it, not where it was dropped', async () => {
    await practiceAfter('e4', 'e6', 'd4');
    await act(async () => lesson().game.goto(1));
    const { game, board } = lesson();
    await act(async () => {
      game.goto(3);
      board.onMove('c7', 'c6');
    });
    expect(lesson().game.moves).toEqual(uciLine('e4', 'e6', 'd4', 'c6'));
    expect(clean()).toBe(false);
  });

  it('counts a slip that lands with the choice of Practice', async () => {
    await exploreAfter('e4');
    // Both from the same render, which showed a line with no move of the learner's.
    const { board, chooseMode } = lesson();
    await act(async () => {
      board.onMove('e7', 'e6');
      chooseMode('practice');
    });
    expect(lesson().game.moves).toEqual(uciLine('e4', 'e6'));
    expect(clean()).toBe(false);
  });
});

describe('useLesson opportunity rows', () => {
  beforeEach(() => void jest.useFakeTimers());
  afterEach(() => void jest.useRealTimers());
  const after = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

  const ADVANCE_TO = ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4'];
  /** A set-up a move ahead of 3...dxe4 4.Nxe4: the position after 4...Bf5, where 5.Bd3? Bxd3. */
  const setup = {
    kind: 'setup',
    at: keyAfter('e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'),
    mistake: 'f1d3',
    reply: 'f5d3',
    mates: false,
  } as const;

  it("previews a row's set-up until the list is left, or the board pressed", async () => {
    await exploreAfter('e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4');
    await act(async () => lesson().pointOpportunity(setup));
    // No route leads there from the board, so nothing walks.
    expect(lesson().guidance.preview).toBe(setup);
    expect(lesson().board.preview).toBe(setup.at);
    await act(async () => lesson().leave());
    expect(lesson().board.preview).toBeUndefined();
    await act(async () => lesson().pointOpportunity(setup));
    await act(async () => lesson().board.onPress?.('e4'));
    expect(lesson().board.preview).toBeUndefined();
  });

  /** The same from 3...dxe4, two moves off. */
  const walked = { ...setup, route: uciLine(...ADVANCE_TO, 'Nxe4', 'Bf5').slice(-2) };

  it('with reduced motion goes straight there, and from one row to the next', async () => {
    await act(async () => {
      root = createRoot();
      render(<Lesson start={uciLine(...ADVANCE_TO)} reducedMotion />);
    });
    await act(async () => lesson().pointOpportunity(walked));
    expect(lesson().guidance.preview).toBe(walked);
    const other = {
      ...walked,
      at: keyAfter(...ADVANCE_TO, 'Nxe4', 'Nf6'),
      route: uciLine(...ADVANCE_TO, 'Nxe4', 'Nf6').slice(-2),
    };
    const drawn = renders.length;
    await act(async () => lesson().pointOpportunity(other));
    expect(renders.slice(drawn).map(({ board }) => board.preview)).not.toContain(undefined);
    expect(lesson().guidance.preview).toBe(other);
  });

  it('goes straight there once reduced motion turns on, partway', async () => {
    await exploreAfter(...ADVANCE_TO);
    await act(async () => lesson().pointOpportunity(walked));
    await after(WALK_MS.dwell);
    await act(async () => render(<Lesson start={uciLine(...ADVANCE_TO)} reducedMotion />));
    expect(lesson().guidance.preview).toBe(walked);
  });

  it('walks nowhere once the board is pressed before the pointer has rested', async () => {
    await exploreAfter(...ADVANCE_TO);
    await act(async () => lesson().pointOpportunity(walked));
    await act(async () => lesson().board.onPress?.('g1'));
    await after(WALK_MS.dwell + 5 * WALK_MS.beat);
    expect(lesson().board.preview).toBeUndefined();
    expect(lesson().pointedSetup).toBeUndefined();
  });

  it('walks there a move at a time, each with its move to play', async () => {
    await exploreAfter('e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4');
    await act(async () => lesson().pointOpportunity(walked));
    // Its row is pointed at from the start; the board leaves the game once the pointer rests.
    expect(lesson().pointedSetup).toBe(walked);
    expect(lesson().guidance.preview).toBeUndefined();
    await after(WALK_MS.dwell);
    expect(lesson().board.previewMove).toEqual(['c3', 'e4']);
    expect(lesson().routeWalk).toMatchObject({ shown: 1, settled: false });
    await after(WALK_MS.beat);
    expect(lesson().board).toMatchObject({ preview: setup.at, previewMove: ['c8', 'f5'] });
    await after(WALK_MS.beat);
    expect(lesson().guidance.preview).toBe(walked);
    expect(lesson().routeWalk).toMatchObject({ shown: 2, settled: true });
  });
});

describe('useLesson while a lesson loads', () => {
  it('offers no move while the game waits on another lesson', async () => {
    await loadingAfter('e4');
    // The store would drop it, and the board would show a move the game hasn't.
    expect(lesson().canPlay).toBe(false);
    expect(lesson().board.movableColor).toBeUndefined();
    await loaded('e4');
    expect(lesson().canPlay).toBe(true);
    expect(lesson().board.movableColor).toBe('black');
  });

  it('keeps a row pressed after the mouse came onto it when the mouse reaches the idea card', async () => {
    await exploreAfter('e4', 'c6', 'd4', 'd5');
    const [first, second] = lesson().guidance.candidates.map(({ move }) => move.uci);
    await act(async () => lesson().pointRow(first, 0));
    await act(async () => lesson().pointRow(second, HOLD_MS));
    await act(async () => lesson().pointRow(second));
    await act(async () => lesson().reachCard(HOLD_MS + 10));
    expect(previewedCandidate(lesson().guidance.preview)?.move.uci).toBe(second);
  });

  it('previews no row while the game waits on another lesson', async () => {
    await loadingAfter('e4');
    await act(async () => lesson().pointRow(uciLine('e4', 'c6')[1]));
    expect(lesson().guidance.preview).toBeUndefined();
    expect(lesson().board.preview).toBeUndefined();
    // The pointing is kept, so it previews once the lesson is shown.
    await loaded('e4');
    expect(previewedCandidate(lesson().guidance.preview)?.san).toBe('c6');
    expect(lesson().board.preview).toBeDefined();
  });

  it('offers no idea to play back while the game waits on another lesson', async () => {
    const line = ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5'];
    await loadingAfter(...line);
    const [note] = lesson().guidance.notes;
    expect(lesson().playback.playable(note)).toBeUndefined();
    await act(async () => lesson().playback.play(note));
    await loaded(...line);
    expect(lesson().playback.playing).toBeUndefined();
    expect(lesson().playback.playable(note)).toBe('plan');
  });
});

describe('useLesson playing back an idea', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const pass = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

  it('steps by itself until the learner steps it, and gives the game board back once stopped', async () => {
    await exploreAfter('e4', 'c6', 'd4', 'd5', 'e5', 'Bf5');
    const { fen } = lesson().board;
    await act(async () => lesson().playback.play(lesson().guidance.notes[0]));
    const first = lesson().board.fen;
    expect(lesson().playback.playing).toMatchObject({ step: 0 });
    await pass(PLAYBACK_STEP_MS);
    expect(lesson().playback.playing).toMatchObject({ step: 1 });
    expect(lesson().board.fen).not.toBe(first);
    await act(async () => lesson().playback.goto(0));
    await pass(2 * PLAYBACK_STEP_MS);
    expect(lesson().playback.playing).toMatchObject({ step: 0 });
    expect(lesson().board.fen).toBe(first);
    await act(async () => lesson().playback.stop());
    expect(lesson().playback.playing).toBeUndefined();
    expect(lesson().board.fen).toBe(fen);
  });
});

describe('useLesson progress', () => {
  /** The marks Explore saved, as `[mark, position key]`. */
  const saved = () =>
    mockFetch.mock.calls.map(([, args]) => {
      const { mark, key } = args as { mark: string; key: string };
      return [mark, key];
    });

  it('marks a position Explore shows', async () => {
    await exploreAfter('e4');
    expect(saved()).toEqual([['seen', keyAfter('e4')]]);
  });

  it('marks nothing at the start, whose rows are every lesson', async () => {
    await exploreAfter();
    expect(saved()).toEqual([]);
  });

  it("passes a line of the learner's own at once, its guide loaded or not", async () => {
    const line = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'];
    // Saved in the Boden-Kieseritzky, which has this position by 2...Nf6 3.Bc4 Nc6.
    const setup: SavedSetup = {
      line: uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nc6', 'Ng5'),
      source: { from: 'maia', rating: 1500 },
      reach: 0.4,
      trapped: 0.1,
      gain: 0.3,
      lines: [{ uci: 'f6e4', share: 0.1, cost: 0.3, answer: 'c4f7' }],
      measured: false,
    };
    const italian = readShippedLesson('italian');
    const kieseritzky = readShippedLesson('boden-kieseritzky');
    const shared = readShippedShared('white');
    const show = (...loaded: LessonFile[]) =>
      act(async () =>
        root!.render(
          <LessonIndexContext value={LESSON_INDEX}>
            <Lesson
              start={uciLine(...line)}
              of={italian}
              through={(moves) => {
                const path = guidePath(LESSON_INDEX, 'white', moves);
                const guides = gameGuides(LESSON_INDEX, path, [italian, ...loaded], shared);
                return playedGuides(guides, (id) => (id === kieseritzky.id ? [setup] : []));
              }}
            />
          </LessonIndexContext>,
        ),
      );
    root = createRoot();
    await show();
    await act(async () => lesson().chooseMode('practice'));
    mockFetch.mockClear();
    await act(async () => lesson().board.onMove('f3', 'g5'));
    expect(clean()).toBe(true);
    const passed = [{ lesson: kieseritzky.id, mark: 'passed', key: keyAfter(...line, 'Ng5') }];
    const writes = () => mockFetch.mock.calls.map(([, args]) => args);
    expect(writes()).toMatchObject(passed);
    await act(async () => lesson().board.onMove('d7', 'd5'));
    await show(kieseritzky);
    expect(writes()).toMatchObject(passed);
  });
});
