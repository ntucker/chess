import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Controller, DataProvider, getDefaultManagers, useController } from '@data-client/react';
import { act, useMemo } from 'react';
import { createRoot, type Root } from 'test-renderer';

import INDEX_FILE from '@/assets/lessons/index.json';
import { InFront } from '@/context/inFront';
import type { Analysis } from '@/evaluation/evaluation';
import { type GameGuides, guideAlone } from '@/lesson/guides';
import type { Lesson, PositionKey } from '@/lesson/lesson';
import {
  ADVANCE,
  readShippedLesson,
  SAMPLE,
  uci,
  uciLine,
  WITH_RARE,
} from '@/lesson/lesson.fixture';
import type { LessonIndex } from '@/lesson/openings';
import { lineKeys } from '@/lesson/select';
import { guidesThrough } from '@/lesson/openings.fixture';
import { BC5 } from '@/lesson/opportunityGuide.fixture';
import type { SavedSetup } from '@/opportunity/saved';
import { AnalysisManager, movesSearch } from '@/resources/analysis';
import { getLessons, type LessonId } from '@/resources/lesson';
import { addMark } from '@/resources/progress';
import { saveSetup } from '@/resources/savedSetups';
import { giveUp, storeAnalysis } from '@/resources/analysis.fixture';
import { type PlayedPerson, playedPerson } from '@/profile/person';
import { game, profileOf } from '@/profile/profile.fixture';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { searched, searchedAs } from '@/stockfish/engine.fixture';

import { listing, partial } from './review.fixture';
import { type Review, useReview } from './useReview';

// Every position the review has Stockfish search, by the moves before it; none answers.
jest.mock('@/stockfish/engine', () => jest.requireActual('@/stockfish/engine.fixture'));
const mockShares = jest.fn(async (..._args: unknown[]) => ({}));
jest.mock('@/maia/engine', () => ({
  maiaEvaluation: jest.fn(),
  maiaExpects: async (rating: number, line: readonly string[]) => ({
    shares: await mockShares(rating, line),
    fingerprint: new Float32Array(64),
  }),
}));
jest.mock('@/engine/demand', () => ({ useNeedsStockfish: () => {} }));
/** The person chosen in the settings, with their games. */
let mockProfile: PlayedPerson | undefined;
jest.mock('@/resources/profiles', () => ({ usePlayedPerson: (id?: object) => id && mockProfile }));
jest.mock('@/settings/SettingsProvider', () => {
  const actual = jest.requireActual<typeof import('@/settings/SettingsProvider')>(
    '@/settings/SettingsProvider',
  );
  const useSettings = () => ({ ...actual.useSettings(), profile: mockProfile });
  return { ...actual, useSettings, useKnownSettings: useSettings };
});

/** The sample as a lesson the index has, which an address can name. */
const CARO_KANN = { ...SAMPLE, id: 'caro-kann' };

const MOVES = ['e2e4', 'e7e5', 'g1f3', 'b8c6'];

let root: Root | undefined;
const controllers: Controller[] = [];
const reviews: Review[] = [];
const managers = () => [new AnalysisManager(), ...getDefaultManagers()];

function Reviewed({
  lesson,
  guessed = false,
  through,
  ...props
}: {
  readonly moves: string[];
  readonly lesson?: Lesson;
  /** The address names no lesson. */
  readonly guessed?: boolean;
  /** The guides the game goes through, where not all in `lesson`. */
  readonly through?: GameGuides;
  readonly opensAt?: number;
  readonly practice?: boolean;
  readonly learner?: 'white' | 'black';
}) {
  controllers.push(useController());
  const guides = useMemo(
    () =>
      through ??
      (lesson ? guideAlone(lesson, props.moves) : guidesThrough({}, 'black', props.moves, [])),
    [through, lesson, props.moves],
  );
  const named = guessed ? undefined : (lesson?.id as LessonId | undefined);
  reviews.push(useReview({ practice: true, learner: 'black', guides, named, ...props }));
  return null;
}

const render = (
  active = true,
  moves = MOVES,
  guide?: Omit<Parameters<typeof Reviewed>[0], 'moves'>,
) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <DataProvider managers={managers}>
        <SettingsProvider>
          <InFront value={active}>
            <Reviewed moves={moves} {...guide} />
          </InFront>
        </SettingsProvider>
      </DataProvider>,
    );
  });

/** Stores `value` as Stockfish's analysis of the position after the first `plies` moves of `moves`. */
const store = (moves: readonly string[], plies: number, value: Analysis) =>
  storeAnalysis(controllers[0], moves.slice(0, plies), value);

/** Stores a sketch of the position after the first `plies` moves. */
const sketch = (plies: number) => store(MOVES, plies, partial(12, ['a2a3', 0.5]));

/** Stores the final analysis of the position after the first `plies` moves of `moves`. */
const finalOf = (moves: readonly string[], plies: number, ...lines: Parameters<typeof listing>) =>
  store(moves, plies, listing(...lines));

/** Stores the final analysis of the position after the first `plies` moves of the usual game. */
const final = (plies: number, ...lines: Parameters<typeof listing>) =>
  finalOf(MOVES, plies, ...lines);

/** Marks `key` seen in `lesson`, as Explore showing it does. */
const study = (lesson: string, key: PositionKey) =>
  act(async () => {
    await controllers.at(-1)!.fetch(addMark, { lesson, mark: 'seen', key });
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  searched.length = 0;
  controllers.length = 0;
  reviews.length = 0;
  mockProfile = undefined;
  jest.useRealTimers();
});

describe('useReview', () => {
  it("lists another guide's book move as one, by either order to the position", async () => {
    const lessons = ['open-game', 'lucchini'].map(readShippedLesson);
    for (const sans of [
      ['e4', 'e5', 'Bc4', 'Bc5', 'Nf3', 'Nc6', 'd3', 'f5'],
      ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'f5'],
    ]) {
      const moves = uciLine(...sans);
      const through = guidesThrough(INDEX_FILE as LessonIndex<string>, 'black', moves, lessons);
      await render(true, moves, { through, opensAt: moves.length, practice: false });
      const { played, candidates, book } = reviews.at(-1)!.guideList!.list;
      expect(played).toBe('f7f5');
      expect(candidates.map(({ move }) => move.uci)).toContain('f7f5');
      expect(book.get('f7f5')).toBe('book');
    }
  });

  it('asks for one position at a time, moving on as each sketch lands', async () => {
    await render();
    expect(searched).toEqual(['']);
    await sketch(0);
    expect(searched).toEqual(['', 'e2e4']);
    expect(reviews.at(-1)!.moves.map(({ status }) => status)).toEqual(Array(4).fill('waiting'));
  });

  it('asks for nothing behind another screen', async () => {
    await render(false);
    expect(searched).toEqual([]);
    await render(true);
    expect(searched).toEqual(['']);
  });

  it('skips a position whose search gave up, and searches it again on Try again', async () => {
    await render();
    const error = new Error('gave up');
    await giveUp(controllers[0], 'stockfish', [], error);
    expect(searched).toEqual(['', 'e2e4']);
    expect(reviews.at(-1)!.moves[0].status).toBe('failed');
    // 1.e4's label needs the start; 2.Nf3's needs none of the positions that gave up.
    expect(reviews.at(-1)!.failure).toBeUndefined();
    await act(async () => reviews.at(-1)!.goto(3));
    expect(reviews.at(-1)!.failure).toBeUndefined();
    await act(async () => reviews.at(-1)!.goto(1));
    expect(reviews.at(-1)!.failure).toBe(error);
    await act(async () => reviews.at(-1)!.tryAgain());
    expect(reviews.at(-1)!.moves[0].status).toBe('waiting');
    expect(reviews.at(-1)!.failure).toBeUndefined();
    expect(searched.at(-1)).toBe('');
  });

  it('searches the move the board rests on, once it has rested about a second', async () => {
    await render();
    jest.useFakeTimers();
    await act(async () => reviews.at(-1)!.goto(3));
    await act(async () => {
      jest.advanceTimersByTime(999);
    });
    expect(reviews.at(-1)!.dwelt).toBeUndefined();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    jest.useRealTimers();
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    // The position before 2.Nf3 first: its label needs it, then the one after.
    expect(searched).toEqual(['', 'e2e4 e7e5']);
    expect(reviews.at(-1)!.visited).toEqual(new Set([3]));
  });

  it('starts afresh when the page is given another game', async () => {
    await render();
    await act(async () => reviews.at(-1)!.goto(3));
    await render(true, ['d2d4']);
    expect(reviews.at(-1)).toMatchObject({ ply: 0, visited: new Set() });
  });

  it('searches a try Stockfish did not list before its own next position, and shows it on the board', async () => {
    await render();
    // 2...Nc6 drops White's expected score from 0.45 to 0.7 for Black: a blunder.
    await final(3, ['g8f6', 0.45], ['d7d6', 0.5]);
    await final(4, ['f1b5', 0.7]);
    await act(async () => reviews.at(-1)!.goto(4));
    expect(reviews.at(-1)!.moment.canRetry).toBe(true);
    await act(async () => reviews.at(-1)!.retry());
    // Back one move, Black to play.
    expect(reviews.at(-1)!.current.turn).toBe('black');
    await act(async () => reviews.at(-1)!.drag.drop('a7', 'a6'));
    expect(searched.at(-1)).toBe('e2e4 e7e5 g1f3 a7a6');
    expect(reviews.at(-1)!.current.move?.san).toBe('a6');
    expect(reviews.at(-1)!.shownLine).toEqual(['e2e4', 'e7e5', 'g1f3', 'a7a6']);
  });

  it("shows the captures of the board's position on a retry, not the game's", async () => {
    // 1. e4 d5 2. exd5 Qxd5: a pawn each in the game.
    const traded = ['e2e4', 'd7d5', 'e4d5', 'd8d5'];
    await render(true, traded);
    expect(reviews.at(-1)!.captures.material.white.lead).toBe(0);
    // 2...Qxd5 lifts White's expected score from 0.45 to 0.7: a blunder by Black.
    await finalOf(traded, 3, ['g8f6', 0.45], ['c7c6', 0.5]);
    await finalOf(traded, 4, ['b1c3', 0.7]);
    await act(async () => reviews.at(-1)!.goto(4));
    await act(async () => reviews.at(-1)!.retry());
    // Back before 2...Qxd5: White is a pawn up, and only White has taken.
    const { captures } = reviews.at(-1)!;
    expect(captures.material.white).toEqual({ pieces: ['pawn'], lead: 1 });
    expect(captures.taken).toEqual({ white: ['pawn'], black: [] });
  });

  it("shows the guide's moves where the game left the guide", async () => {
    // White's 4.h4 isn't among the guide's replies to 3...Bf5.
    const moves = uciLine(...ADVANCE, 'Bf5', 'h4', 'h5');
    await render(true, moves, { lesson: CARO_KANN, opensAt: 7 });
    const { theory, guideList } = reviews.at(-1)!;
    expect(theory?.departure).toEqual({ kind: 'left', ply: 6 });
    expect(theory?.step).toBe('left');
    // The list the lesson shows after 3...Bf5, without 4.h4.
    expect(guideList?.list.candidates.length).toBeGreaterThan(0);
    expect(guideList?.list.candidates.map(({ san }) => san)).not.toContain('h4');
  });

  it('retries where the learner left a guide only once they chose or studied its lesson', async () => {
    // Black's 3...h6 isn't among the guide's moves after 3.e5.
    const moves = uciLine(...ADVANCE, 'h6');
    await render(true, moves, { lesson: CARO_KANN, opensAt: 0 });
    expect(reviews.at(-1)!.moments).toContain(6);
    await act(async () => root?.unmount());
    root = undefined;
    await render(true, moves, { lesson: CARO_KANN, opensAt: 0, guessed: true });
    expect(reviews.at(-1)!.theory?.departure).toEqual({ kind: 'left', ply: 5 });
    expect(reviews.at(-1)!.moments).not.toContain(6);
    await study(CARO_KANN.id, lineKeys(moves)[1]);
    expect(reviews.at(-1)!.moments).toContain(6);
  });

  it("marks the guide's rows from any lesson of its side, which studies only that lesson", async () => {
    // At White's 3.e5; Black's 3...h6 leaves the guide.
    const moves = uciLine(...ADVANCE, 'h6');
    await render(true, moves, { lesson: CARO_KANN, opensAt: 5, guessed: true });
    const rows = () => reviews.at(-1)!.guideList!.list;
    const [{ move, next }] = rows().candidates;
    expect(rows().marks.size).toBe(0);
    await study('slav', next);
    expect([...rows().marks]).toEqual([[move.uci, 'seen']]);
    expect(reviews.at(-1)!.moments).not.toContain(6);
  });

  it("searches the guide's rows together once every move is judged, then one by one if that gave up", async () => {
    const moves = uciLine(...ADVANCE, 'Bf5', 'h4', 'h5');
    await render(true, moves, { lesson: CARO_KANN, opensAt: 7 });
    // Every position searched, each listing only the move the game played there.
    for (const [n, uci] of [...moves, 'a2a3'].entries()) await finalOf(moves, n, [uci, 0.5]);
    const before = moves.slice(0, 6);
    const rows = reviews.at(-1)!.guideList!.list.candidates.map(({ move }) => move.uci);
    const [first, second] = rows;
    expect(searched.at(-1)).toBe(searchedAs(before, movesSearch(rows).only));
    await giveUp(controllers[0], movesSearch(rows), before);
    expect(searched.at(-1)).toBe([...moves.slice(0, 6), first].join(' '));
    // A row whose search gave up is passed over for the next.
    await giveUp(controllers[0], 'stockfish', [...before, first]);
    expect(searched.at(-1)).toBe([...moves.slice(0, 6), second].join(' '));
  });

  it('searches where a row pointed at leads first, as the lesson does', async () => {
    const moves = uciLine(...ADVANCE, 'Bf5', 'h4', 'h5');
    await render(true, moves, { lesson: CARO_KANN, opensAt: 7 });
    for (const [n, uci] of [...moves, 'a2a3'].entries()) await finalOf(moves, n, [uci, 0.5]);
    const rows = reviews.at(-1)!.guideList!.list.candidates.map(({ move }) => move.uci);
    const [, second] = rows;
    await giveUp(controllers[0], movesSearch(rows), moves.slice(0, 6));
    await act(async () => reviews.at(-1)!.point(second));
    expect(searched.at(-1)).toBe([...moves.slice(0, 6), second].join(' '));
  });

  it("searches the guide's rare rows once the list shows them", async () => {
    // At 3.e5, where White has rare replies to 2...d5.
    const moves = uciLine(...ADVANCE);
    await render(true, moves, { lesson: WITH_RARE, opensAt: 5 });
    for (const [n, uci] of [...moves, 'c7c5'].entries()) await finalOf(moves, n, [uci, 0.5]);
    const before = moves.slice(0, 4);
    const list = reviews.at(-1)!.guideList!.list;
    // Every common row judged.
    const common = list.candidates.map(({ move }) => move.uci);
    const unlisted = common.filter((uci) => uci !== moves[4]);
    expect(searched.at(-1)).toBe(searchedAs(before, movesSearch(unlisted).only));
    await storeAnalysis(
      controllers[0],
      before,
      listing(...unlisted.map((uci): [string, number] => [uci, 0.5])),
      movesSearch(unlisted),
    );
    const rare = searchedAs(before, movesSearch(list.rare.map(({ move }) => move.uci)).only);
    expect(searched).not.toContain(rare);
    await act(async () => reviews.at(-1)!.showRare(true));
    expect(reviews.at(-1)!.guideList?.rareShown).toBe(true);
    expect(searched.at(-1)).toBe(rare);
  });

  it.each([
    ['not judged', false],
    ['judged otherwise', true],
  ])(
    'judges the move the game played by where it leads, as its label is, one the lesson had %s',
    async (_, inLesson) => {
      // At 3.e5, which the position's search doesn't list: 0.2 worse where it leads, a blunder.
      const moves = uciLine(...ADVANCE);
      await render(true, moves, { lesson: CARO_KANN, opensAt: 5 });
      for (const [n, uci] of moves.entries()) if (n !== 4) await finalOf(moves, n, [uci, 0.5]);
      const listed = () => reviews.at(-1)!.guideList!.list;
      const rows = listed().candidates.map(({ move }) => move.uci);
      expect(rows).toContain('e4e5');
      const before = moves.slice(0, 4);
      if (inLesson)
        await storeAnalysis(controllers[0], before, listing(['e4e5', 0.5]), movesSearch(['e4e5']));
      await finalOf(moves, 4, ['h2h3', 0.5], ['a2a3', 0.5], ['h2h4', 0.5]);
      await finalOf(moves, 5, ['c7c5', 0.3]);
      expect(listed().verdicts?.get('e4e5')?.quality).toBe('blunder');
      const others = movesSearch(rows.filter((uci) => uci !== 'e4e5')).only;
      expect(searched.filter((search) => search.includes('only'))).toEqual([
        searchedAs(before, others),
      ]);
    },
  );

  it("judges the guide's rows once the search before the move is final", async () => {
    const moves = uciLine(...ADVANCE, 'Bf5', 'h4', 'h5');
    await render(true, moves, { lesson: CARO_KANN, opensAt: 7 });
    const listed = () => reviews.at(-1)!.guideList?.list;
    const [first, second] = listed()!.candidates.map(({ move }) => move.uci);
    expect(listed()?.verdicts?.size).toBe(0);
    // Stockfish lists the guide's first two replies to 3...Bf5; the second loses White a fifth
    // of its expected score, a blunder.
    await finalOf(moves, 6, [first, 0.5], [second, 0.3]);
    expect(listed()?.verdicts?.get(first)?.quality).toBe('best');
    expect(listed()?.verdicts?.get(second)?.quality).toBe('blunder');
  });

  it("says what the guide's moves do for the opportunities, and lists and judges those moves", async () => {
    // The Stafford's 6.Be2: 6...Ng4 keeps its trap, though the guide lists only 6...h5.
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Be2', 'h5');
    await render(true, moves, { lesson, opensAt: moves.length, practice: false });
    const ng4 = uci(...BC5, 'Be2', 'Ng4');
    const { list } = reviews.at(-1)!.guideList!;
    expect(list?.candidates.map(({ san }) => san)).toEqual(['h5']);
    expect(list?.stepRows.map(({ move }) => move.uci)).toEqual([ng4]);
    expect(list?.steps?.get(ng4)?.kind).toBe('answer');
    for (const [n, played] of [...moves, 'a2a3'].entries()) await finalOf(moves, n, [played, 0.5]);
    expect(searched.at(-1)).toBe(searchedAs(moves.slice(0, -1), [ng4]));
  });

  it("credits a saved set-up's shares to the source that measured it", async () => {
    // Off the Stafford's guide: 3...d6, where 4.Nxf7? gives a knight away.
    const moves = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nxf7', 'Kxf7');
    const setup: SavedSetup = {
      line: moves.slice(0, 6),
      source: { from: 'maia', rating: 1500 },
      reach: 0.4,
      trapped: 0.05,
      gain: 0.5,
      lines: [{ uci: moves[6], share: 0.05, cost: 0.3, answer: moves[7] }],
      measured: true,
    };
    const lesson = readShippedLesson('stafford');
    await render(true, moves, { lesson, opensAt: 7, practice: false });
    await act(async () => {
      await controllers[0].fetch(saveSetup, { lesson: 'stafford', setup });
    });
    const { list } = reviews.at(-1)!.guideList!;
    expect(list.steps?.get(moves[6])).toMatchObject({
      among: [{ share: 0.05, sharedBy: setup.source }],
    });
    expect([...list.opportunities]).toEqual([moves[6]]);
  });

  it("names the answer to the opponent's mistake only once the review shows it", async () => {
    // The Stafford's 6.Bg5 is a mistake 6...Nxe4 punishes; Black missed it.
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Bg5', 'h6');
    const stepOf = () => reviews.at(-1)!.guideList!.list.steps?.get(uci(...BC5, 'Bg5'));
    await render(true, moves, { lesson, opensAt: BC5.length + 1 });
    expect(stepOf()).toBeUndefined();
    await finalOf(moves, moves.length - 1, ['f6e4', 0.7]);
    expect(stepOf()).toBeUndefined();
    // Nor does the same list on a side line's move from there.
    await act(async () => reviews.at(-1)!.instead(uci(...BC5, 'h3')));
    expect(reviews.at(-1)!.side).toMatchObject({ from: BC5.length, at: 1 });
    expect(reviews.at(-1)!.guideList!.list.steps?.size).toBeGreaterThan(0);
    expect(stepOf()).toBeUndefined();
    await act(async () => reviews.at(-1)!.goto(moves.length));
    await act(async () => reviews.at(-1)!.showAnswer());
    await act(async () => reviews.at(-1)!.goto(moves.length - 1));
    expect(stepOf()).toMatchObject({ kind: 'reply', answer: { san: 'Nxe4' } });
  });

  it('keeps an answer hidden on a side line that comes to its position another way', async () => {
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Bg5', 'h6');
    await render(true, moves, { lesson, opensAt: 0 });
    await finalOf(moves, moves.length - 1, ['f6e4', 0.7]);
    // The game's moves, but for 1.Nf3 Nf6 2.e4 e5 in place of 1.e4 e5 2.Nf3 Nf6.
    const line = uciLine('Nf3', 'Nf6', 'e4', 'e5', ...BC5.slice(4), 'Bg5', 'a6');
    const step = async (move: string) =>
      act(async () => reviews.at(-1)!.drag.drop(move.slice(0, 2), move.slice(2, 4)));
    for (const move of line.slice(0, -1)) await step(move);
    const { side, hidden, guideList } = reviews.at(-1)!;
    expect(side).toMatchObject({ from: 0, at: line.length - 1 });
    expect(hidden).toBeUndefined();
    expect(guideList!.list.steps?.size).toBeGreaterThan(0);
    expect(guideList!.list.steps?.get(line.at(-2)!)).toBeUndefined();
    await step(line.at(-1)!);
    // No list there either, so no search or lichess count goes to rows that don't show.
    expect(reviews.at(-1)!).toMatchObject({ hidden: 'until found', guideList: undefined });
    await act(async () => reviews.at(-1)!.goto(moves.length));
    await act(async () => reviews.at(-1)!.showAnswer());
    await act(async () => reviews.at(-1)!.goto(0));
    await act(async () => reviews.at(-1)!.toSide(line.length));
    expect(reviews.at(-1)!.hidden).toBeUndefined();
    expect(reviews.at(-1)!.guideList).toBeDefined();
  });

  it('keeps an answer hidden at an earlier move of the game from the same position', async () => {
    // Black finds 7...h5 at neither: 7...Qh4 is good, and 9...a6, back in the same position, isn't.
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Be2', 'Ng4', 'O-O', 'Qh4', 'Re1', 'Qd8', 'Rf1', 'a6');
    const earlier = BC5.length + 4;
    await render(true, moves, { lesson, opensAt: earlier });
    for (const [n, played] of moves.slice(0, -1).entries()) await finalOf(moves, n, [played, 0.5]);
    await finalOf(moves, moves.length - 1, ['h7h5', 0.1]);
    await finalOf(moves, moves.length, ['a2a3', 0.5]);
    expect(reviews.at(-1)!.moment.hidden).toBeUndefined();
    expect(reviews.at(-1)!).toMatchObject({ hidden: 'until found', guideList: undefined });
    await act(async () => reviews.at(-1)!.goto(moves.length));
    expect(reviews.at(-1)!.hidden).toBe('until retry');
    await act(async () => reviews.at(-1)!.showAnswer());
    await act(async () => reviews.at(-1)!.goto(earlier));
    expect(reviews.at(-1)!.hidden).toBeUndefined();
    expect(reviews.at(-1)!.guideList).toBeDefined();
  });

  it.each([
    ['Show best is pressed', async () => act(async () => reviews.at(-1)!.showAnswer())],
    [
      'a try passes',
      async () => {
        await act(async () => reviews.at(-1)!.retry());
        await act(async () => reviews.at(-1)!.drag.drop('h7', 'h5'));
      },
    ],
  ])('shows an answer at both mistakes from the same position once %s at one', async (_, show) => {
    // Black misses 7...h5 twice, with 7...Qh4 and, back in the same position, with 9...a6.
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Be2', 'Ng4', 'O-O', 'Qh4', 'Re1', 'Qd8', 'Rf1', 'a6');
    const earlier = BC5.length + 4;
    await render(true, moves, { lesson, opensAt: moves.length });
    for (const [n, played] of [...moves, 'a2a3'].entries()) {
      const missed = n === earlier - 1 || n === moves.length - 1;
      await finalOf(moves, n, missed ? ['h7h5', 0.1] : [played, 0.5]);
    }
    expect(reviews.at(-1)!).toMatchObject({ hidden: 'until retry', guideList: undefined });
    await act(async () => reviews.at(-1)!.goto(earlier));
    expect(reviews.at(-1)!.hidden).toBe('until retry');
    await show();
    expect(reviews.at(-1)!.hidden).toBeUndefined();
    await act(async () => reviews.at(-1)!.goto(moves.length));
    expect(reviews.at(-1)!).toMatchObject({
      hidden: undefined,
      moment: { revealed: true, canRetry: true, tries: [] },
    });
    expect(reviews.at(-1)!.guideList).toBeDefined();
  });

  it('leaves out the row of a move only a trap lists while its answer is hidden', async () => {
    // The Stafford's 6.Be2 Ng4 7.O-O, off the guide, which 7...h5 punishes; Black missed it.
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Be2', 'Ng4', 'O-O', 'a6');
    await render(true, moves, { lesson, opensAt: moves.length - 1 });
    expect(reviews.at(-1)!.guideList?.list).toBeUndefined();
    await act(async () => reviews.at(-1)!.goto(moves.length));
    await act(async () => reviews.at(-1)!.showAnswer());
    await act(async () => reviews.at(-1)!.goto(moves.length - 1));
    expect(reviews.at(-1)!.guideList?.list.stepRows.map(({ san }) => san)).toEqual(['O-O']);
  });

  it("names the lesson side's traps as theirs for a learner of the other side", async () => {
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Be2');
    const learner = 'white';
    await render(true, moves, { lesson, opensAt: moves.length, learner, practice: false });
    expect(reviews.at(-1)!.guideList?.list).toMatchObject({ trapsBy: 'black', owner: 'White' });
  });

  it("marks its rows by the lesson's side, not the learner's", async () => {
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Be2');
    const opensAt = moves.length;
    await render(true, moves, { lesson, opensAt, learner: 'white', practice: false });
    const rows = () => reviews.at(-1)!.guideList!.list;
    const [{ move, next }] = rows().candidates;
    await study('london', next);
    expect(rows().marks.size).toBe(0);
    await study('slav', next);
    expect([...rows().marks]).toEqual([[move.uci, 'seen']]);
  });

  it("counts the chosen person's games for the replies to the learner's lesson, not to the other side's", async () => {
    const lesson = readShippedLesson('stafford');
    const moves = uciLine(...BC5, 'Be2');
    const blitz = game('white', ...BC5, 'Be2');
    mockProfile = playedPerson(profileOf({ ...blitz, speed: 'rapid' }, blitz, blitz), 'rapid');
    const listed = async (learner: 'white' | 'black') => {
      await render(true, moves, { lesson, opensAt: moves.length, learner, practice: false });
      const { owner, person, theirs } = reviews.at(-1)!.guideList!.list;
      return { owner, person: person && [person.name, person.speed], theirs };
    };
    // `person`: whose games the traps' chances count, only those at the format chosen.
    expect(await listed('black')).toEqual({
      owner: 'Ned',
      person: ['Ned', 'rapid'],
      theirs: expect.objectContaining({ games: 1 }),
    });
    // Players at their level, beside them: Maia's estimate, signed out.
    expect(mockShares.mock.lastCall).toEqual([expect.any(Number), moves.slice(0, -1)]);
    // Judged by Black's lesson, White's moves are the learner's own.
    expect(await listed('white')).toEqual({
      owner: 'White',
      person: undefined,
      theirs: undefined,
    });
  });

  it("tries a move other than the game's at the position before a moment still hidden", async () => {
    await render();
    // 2...Nc6 is a blunder, as above; its better moves show only once found.
    await final(3, ['g8f6', 0.45], ['d7d6', 0.5]);
    await final(4, ['f1b5', 0.7]);
    await act(async () => reviews.at(-1)!.goto(3));
    await act(async () => reviews.at(-1)!.drag.drop('a7', 'a6'));
    const tried = reviews.at(-1)!;
    expect([tried.ply, tried.side]).toEqual([4, undefined]);
    expect(tried.current.move?.san).toBe('a6');
    expect(tried.shownLine).toEqual(['e2e4', 'e7e5', 'g1f3', 'a7a6']);
  });

  it("plays a move in place of a moment's, dragged on its board, as a try while still hidden", async () => {
    await render();
    // 2...Nc6 is a blunder, as above.
    await final(3, ['g8f6', 0.45], ['d7d6', 0.5]);
    await final(4, ['f1b5', 0.7]);
    await act(async () => reviews.at(-1)!.goto(4));
    // Black may drag as before 2...Nc6, the knight from where it stands now.
    const { drag } = reviews.at(-1)!;
    expect(drag.movableColor).toBe('both');
    expect([drag.dests.a7, drag.dests.b8]).toEqual([['a5', 'a6'], undefined]);
    expect(drag.dests.c6).toEqual(['a6']);
    await act(async () => reviews.at(-1)!.drag.drop('a7', 'a6'));
    const tried = reviews.at(-1)!;
    expect([tried.ply, tried.side, tried.current.move?.san]).toEqual([4, undefined, 'a6']);
  });

  it("plays Stockfish's move in place of a moment's in a side line once its answer shows", async () => {
    await render(true, MOVES, { practice: false });
    await final(3, ['g8f6', 0.45], ['d7d6', 0.5]);
    await final(4, ['f1b5', 0.7]);
    await act(async () => reviews.at(-1)!.goto(4));
    await act(async () => reviews.at(-1)!.instead('g8f6'));
    expect(reviews.at(-1)!.side).toMatchObject({ from: 3, at: 1 });
    expect(reviews.at(-1)!.current.move?.san).toBe('Nf6');
    // The knight that played it, dragged on, plays in its place on the line too.
    await act(async () => reviews.at(-1)!.drag.drop('f6', 'h6'));
    expect(reviews.at(-1)!.side?.moves.map(({ san }) => san)).toEqual(['Nh6']);
  });

  it('shows every answer of a game not played in Practice, where a move off the game plays a side line', async () => {
    await render(true, MOVES, { practice: false });
    // 2...Nc6 is a blunder, as above.
    await final(3, ['g8f6', 0.45], ['d7d6', 0.5]);
    await final(4, ['f1b5', 0.7]);
    await act(async () => reviews.at(-1)!.goto(4));
    expect(reviews.at(-1)!.moment).toMatchObject({
      canRetry: false,
      hidden: undefined,
      revealed: true,
      answer: { uci: 'g8f6' },
    });
    await act(async () => reviews.at(-1)!.goto(3));
    await act(async () => reviews.at(-1)!.drag.drop('a7', 'a6'));
    expect(reviews.at(-1)!.side).toMatchObject({ from: 3, at: 1 });
  });

  it('plays a side line on the board, searches and judges its move shown, and steps back to the game', async () => {
    await render();
    // 1...e5 2.Nf3: White's expected score 0.45 at either.
    await final(2, ['g1f3', 0.45], ['f1c4', 0.47]);
    await act(async () => reviews.at(-1)!.goto(2));
    await act(async () => reviews.at(-1)!.drag.drop('b1', 'c3'));
    const onSide = reviews.at(-1)!;
    expect(onSide.current.move?.san).toBe('Nc3');
    expect(onSide.shownLine).toEqual(['e2e4', 'e7e5', 'b1c3']);
    expect(onSide.steps).toMatchObject({ moves: ['e2e4', 'e7e5', 'b1c3'], ply: 3 });
    // Stockfish didn't list 2.Nc3: the position after it goes first, as the learner waits for its label.
    expect(onSide.side?.shown?.move.status).toBe('waiting');
    expect(searched.at(-1)).toBe('e2e4 e7e5 b1c3');
    await finalOf(['e2e4', 'e7e5', 'b1c3'], 3, ['g8f6', 0.47]);
    expect(reviews.at(-1)!.side?.shown?.move).toMatchObject({ mover: 'white', status: 'judged' });
    expect(reviews.at(-1)!.side?.moves.map(({ san }) => san)).toEqual(['Nc3']);
    // The stepper's back goes to the game's position it left; forward then follows the game.
    await act(async () => reviews.at(-1)!.steps.goto(2));
    expect(reviews.at(-1)!.side).toMatchObject({ from: 2, at: undefined });
    expect(reviews.at(-1)!.steps.moves).toEqual(MOVES);
    await act(async () => reviews.at(-1)!.steps.goto(3));
    expect(reviews.at(-1)!.current.move?.san).toBe('Nf3');
    expect(reviews.at(-1)!.side).toBeUndefined();
  });

  it("says a side line's search gave up, and searches it again on Try again", async () => {
    await render();
    await final(2, ['g1f3', 0.45], ['f1c4', 0.47]);
    await act(async () => reviews.at(-1)!.goto(2));
    await act(async () => reviews.at(-1)!.drag.drop('b1', 'c3'));
    const line = ['e2e4', 'e7e5', 'b1c3'];
    const error = new Error('gave up');
    await giveUp(controllers[0], 'stockfish', line, error);
    expect(reviews.at(-1)!.failure).toBe(error);
    expect(searched.at(-1)).not.toBe(line.join(' '));
    await act(async () => reviews.at(-1)!.tryAgain());
    expect(reviews.at(-1)!.failure).toBeUndefined();
    expect(searched.at(-1)).toBe(line.join(' '));
  });

  it('judges a side line by the guide it goes on in, which the game never got to', async () => {
    // After 3.Bc4, 3...Nc6 goes on in the Italian, whose 4.Ng5 is book.
    const moves = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Nxe4');
    const ids = ['boden-kieseritzky', 'italian'] as const;
    const lessons = ids.map(readShippedLesson);
    await render(true, moves, {
      lesson: lessons[0],
      opensAt: 6,
      practice: false,
      learner: 'white',
    });
    await act(async () => reviews.at(-1)!.instead('b8c6'));
    await act(async () => reviews.at(-1)!.drag.drop('f3', 'g5'));
    // Until its lesson loads, no guide's list stands in for it.
    expect(reviews.at(-1)!.guideList).toBeUndefined();
    await act(async () => void controllers.at(-1)!.setResponse(getLessons, ids, lessons));
    const { candidates, played } = reviews.at(-1)!.guideList!.list;
    expect(played).toBe('f3g5');
    expect(candidates.find(({ move }) => move.uci === played)?.move.book).toBeTruthy();
  });

  it("judges a side line by the learner's lessons first, though the game went through the other side's", async () => {
    // Black has no lesson for 2...Nc6 3.Bb5, but 2...Nf6 is the Stafford's book move.
    const moves = uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Bb5');
    const lesson = readShippedLesson('ruy-lopez');
    await render(true, moves, { lesson, opensAt: 4, practice: false, guessed: true });
    const stafford = [readShippedLesson('stafford')];
    await act(async () => void controllers.at(-1)!.setResponse(getLessons, ['stafford'], stafford));
    await act(async () => reviews.at(-1)!.instead('g8f6'));
    const { candidates } = reviews.at(-1)!.guideList!.list;
    expect(candidates.find(({ move }) => move.uci === 'g8f6')?.move.book).toBeTruthy();
  });

  it("lists the guide's moves where a side line's move was played, and searches what they need", async () => {
    // White's 4.h4 isn't among the guide's replies to 3...Bf5.
    const moves = uciLine(...ADVANCE, 'Bf5', 'h4', 'h5');
    const before = moves.slice(0, 6);
    await render(true, moves, { lesson: CARO_KANN, opensAt: 7, practice: false });
    for (const [n, played] of [...moves, 'a2a3'].entries()) await finalOf(moves, n, [played, 0.5]);
    const { list } = reviews.at(-1)!.guideList!;
    const [first, second] = list.candidates.map(({ move }) => move.uci);
    await act(async () => reviews.at(-1)!.instead(second));
    const listed = () => reviews.at(-1)!.guideList;
    expect(listed()?.list).toMatchObject({ position: list.position, played: second });
    expect(listed()?.list.candidates).toEqual(list.candidates);
    // The side line's own move first, then the list's other row: an early look, then where it leads.
    expect(searched.at(-1)).toBe([...before, second].join(' '));
    await finalOf([...before, second], 7, ['e7e6', 0.5]);
    expect(searched.at(-1)).toBe(searchedAs(before, movesSearch([first]).only));
    await giveUp(controllers[0], movesSearch([first]), before);
    expect(searched.at(-1)).toBe([...before, first].join(' '));
    // Another of its rows plays in the move's place at once.
    await act(async () => reviews.at(-1)!.instead(first));
    expect(listed()?.list).toMatchObject({ position: list.position, played: first });
    // A move further along lists the position it was played from, judged there.
    const onward = [...before, first];
    await act(async () => reviews.at(-1)!.drag.drop('a7', 'a6'));
    expect(reviews.at(-1)!.side).toMatchObject({ at: 2 });
    expect(listed()?.list.position).toBe(lineKeys(onward).at(-1));
    await finalOf(onward, 7, ['a7a6', 0.1]);
    await finalOf([...onward, 'a7a6'], 8, ['f1d3', 0.1]);
    // White's score is 0.1 after 4...a6, and 0.5 after 4...e6, the guide's only move there.
    await giveUp(controllers[0], movesSearch(['e7e6']), onward);
    expect(searched.at(-1)).toBe([...onward, 'e7e6'].join(' '));
    await finalOf([...onward, 'e7e6'], 8, ['f1d3', 0.5]);
    expect(listed()?.list.verdicts?.get('e7e6')?.quality).toBe('blunder');
  });
});
