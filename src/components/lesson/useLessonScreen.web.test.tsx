import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, type ReactElement, use, useMemo, useReducer } from 'react';
import { createRoot, type Root } from 'test-renderer';

import INDEX_FILE from '@/assets/lessons/index.json';
import { gameReducer, startGame } from '@/game/game';
import type { Color } from '@/game/replay';
import type { GameStore } from '@/game/useGame';
import type { Lesson } from '@/lesson/lesson';
import { keyAfter, readShippedLesson, uci, uciLine } from '@/lesson/lesson.fixture';
import type { TrapStep } from '@/lesson/opportunityGuide';
import { BC5, START } from '@/lesson/opportunityGuide.fixture';
import {
  guidePath,
  type LessonIndex,
  lessonIndex,
  namedPath,
  openingsId,
  pickingMoves,
} from '@/lesson/openings';
import {
  FIXTURE_INDEX,
  FIXTURE_LESSONS,
  guideLesson,
  guidesThrough,
  MEETING_INDEX,
  meetingGuides,
  MEETING_LESSONS,
  MEETING_LINE,
} from '@/lesson/openings.fixture';
import { type LessonId, LessonIndexContext } from '@/resources/lesson';
import {
  opportunityHref,
  opportunityName,
  addressPlayed,
  type PlayedGame,
  positionHref,
  readOrigin,
  reviewHref,
} from '@/review/address';
import { type SavedProgress, UNTOUCHED, withMark } from '@/progress/progress';
import { DEFAULT_SETTINGS } from '@/settings/settings';
import type * as SettingsModule from '@/settings/settings';

import { shownRows } from '@/lesson/guidance';
import { guideList } from '@/lesson/guideList';
import { lessonView } from '@/lesson/view';
import type { useLichessShares } from '@/lichess/useLichessShares';

import type { OpenedOpportunity } from './OpportunityGuide';
import { type LessonScreenModel, useLessonScreen } from './useLessonScreen';
import { MEASURE_REVISION, type SavedSetup, type SavedSetups } from '@/opportunity/saved';
import type { LineReply, OurTurn } from '@/opportunity/lines';
import type { Setup } from '@/opportunity/setups';
import type { FinderAsk, SetupMeasureRun, SetupRun } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import type { PersonChoice } from '@/profile/person';
import { game, NED, profileOf } from '@/profile/profile.fixture';
import { newProfile, type ProfileGames, type ProfileId } from '@/profile/profile';
import { TRAINING_VERSION, type Trained } from '@/profile/training';
import { type FacingParts, facingParts } from '@/lesson/facingPart';
import { addMark } from '@/resources/progress';
import { keepMeasure, saveSetup, unsaveSetup } from '@/resources/savedSetups';

// What useLesson reads besides the lesson and the game is stood in for
// (useLesson.fixture.ts), and nobody replies with auto play off, as in every
// test here but one: these are about what the screen shows, not the engines.
type StandIns = typeof import('@/lesson/useLesson.fixture');
function mockStandIns() {
  return jest.requireActual<StandIns>('@/lesson/useLesson.fixture');
}
jest.mock('@/analysis/useMoveQualities', () => mockStandIns().moveQualities);
jest.mock('@/resources/analysis', () => mockStandIns().analysis);
jest.mock('@/resources/opponent', () => mockStandIns().opponent);
const mockPush = jest.fn();
jest.mock('@/components/navigation', () => ({ usePushUnlessNavigating: () => mockPush }));
jest.mock('@/engine/demand', () => mockStandIns().demand);
jest.mock('@/lichess/useLevelShares', () => ({ useLevelShares: () => undefined }));
jest.mock('@/resources/guesses', () => ({
  ...jest.requireActual<object>('@/resources/guesses'),
  useGuesses: () => undefined,
}));
// Whether a network is trained on the person played against: not unless a test says.
let mockTrained: Pick<Trained, 'games' | 'version'> | undefined;
jest.mock('@/resources/training', () => ({
  ...jest.requireActual<object>('@/resources/training'),
  useTrained: () => mockTrained,
}));
// No lichess account unless a test answers: asking would load Maia's networks.
const mockLichessShares = jest.fn<typeof useLichessShares>(() => undefined);
jest.mock('@/lichess/useLichessShares', () => ({
  useLichessShares: (...args: Parameters<typeof useLichessShares>) => mockLichessShares(...args),
}));
const mockClose = jest.fn();
const mockRename = jest.fn();
jest.mock('./useOpeningsAddress', () => ({
  useCloseOpportunity: () => mockClose,
  useRenameOpportunity: () => mockRename,
}));
// The set-up estimate finds nothing; what it is asked is recorded.
const mockUseFinder = jest.fn((_ask: unknown): SetupRun => ({
  line: [],
  setups: [],
  running: false,
}));
// A set-up's measure answers nothing unless a test says; what it is asked is recorded.
const mockUnmeasured: SetupMeasureRun = { whole: false, running: false };
const mockUseMeasure = jest.fn((_ask: FinderAsk | undefined): SetupMeasureRun => mockUnmeasured);
jest.mock('@/opportunity/useFinder', () => ({
  useSetupFinder: (ask: unknown) => mockUseFinder(ask),
  useSetupMeasure: (ask: FinderAsk | undefined) => mockUseMeasure(ask),
}));
// Whether lessons download, as on the web, or are on the device, as on Android.
let mockDownload = true;
jest.mock('@/resources/lessonData', () => ({
  get LESSONS_DOWNLOAD() {
    return mockDownload;
  },
}));
const mockFetchIfStale = jest.fn((..._args: unknown[]) => {});
const mockFetch = jest.fn(async (..._args: unknown[]) => {});
// Whether lichess is signed in (`getLichessSignedIn`), and the saved set-ups: neither unless a test signs in or saves.
let mockSignedIn = false;
let mockSaved: SavedSetups | undefined;
// The one person whose games the device has (`getPerson`): nobody unless a test plays against one (`playAgainst`).
let mockPerson: (ProfileGames & Pick<PersonChoice, 'speed'>) | undefined;
// The learner's marks (`getProgress`), which `addMark` adds to in the test that plays for them.
let mockProgress: SavedProgress = {};
jest.mock('@data-client/react', () => ({
  ...mockStandIns().dataClient(() => ({ fetch: mockFetch, fetchIfStale: mockFetchIfStale })),
  useSuspense: () => mockProgress,
  useDLE: (endpoint: { name: string }, args?: unknown) => {
    if (endpoint.name === 'getSavedSetups') return { data: { lessons: mockSaved } };
    if (endpoint.name === 'getLesson') return mockHome(args as LessonId | null);
    if (endpoint.name === 'getFacing')
      return { data: args ? mockFacing(args as LessonId[]) : undefined };
    if (endpoint.name === 'getPerson') return { data: mockMet(args as ProfileId | null) };
    if (endpoint.name === 'getLessons')
      return { data: args ? mockBeside(args as LessonId[]) : undefined };
    return { data: mockSignedIn };
  },
  // The one derived view read here: the person's games that count (`usePlayedPerson`).
  useQuery: (query: { process: (data: object, args: unknown) => unknown }, id: ProfileId | null) =>
    id ? query.process({ person: mockMet(id) }, id) : undefined,
}));
// The other guides' lessons at the board's position (`getLessons`): never loaded, unless a test
// says.
const mockBeside = jest.fn((_ids: readonly LessonId[]): readonly Lesson[] | undefined => undefined);
// What the other side's guides say (`getFacing`): never loaded, unless a test says.
const mockFacing = jest.fn((_ids: readonly LessonId[]): FacingParts | undefined => undefined);
/** `mockPerson`, if `asked` is them. */
const mockMet = (asked: ProfileId | null) => {
  const { isPerson } = jest.requireActual<typeof SettingsModule>('@/settings/settings');
  const isMet = asked && mockPerson && isPerson(asked)(mockPerson);
  return isMet ? { ...mockPerson, accounts: [mockPerson] } : undefined;
};
// The lesson an opened set-up was saved or found in (`getLesson`): a sample's, loaded, unless a test says.
type Home = { readonly data?: Lesson; readonly loading: boolean };
let mockHome: (id: LessonId | null) => Home;
const sampleHome: typeof mockHome = (id) => ({
  data: id ? (FIXTURE_LESSONS as Partial<Record<LessonId, Lesson>>)[id] : undefined,
  loading: false,
});
beforeEach(() => {
  mockHome = sampleHome;
});
const mockSettings = { ...DEFAULT_SETTINGS, auto: false };
jest.mock('@/settings/SettingsProvider', () => mockStandIns().settingsProvider(() => mockSettings));
/** Picks `person`, whose games the device has, as who the learner plays against. */
const playAgainst = (person: NonNullable<typeof mockPerson>) => {
  mockPerson = person;
  mockSettings.profile = { site: person.site, name: person.name, speed: person.speed };
};

const CARO_KANN = FIXTURE_LESSONS['caro-kann'] as Lesson;
/** The Italian, and a Boden-Kieseritzky that gets to its 2...Nc6 too, the knights going out and back. */
const MEETING_AT_FIRST = [
  MEETING_LESSONS.italian,
  guideLesson('boden-kieseritzky', 'white', [
    ...MEETING_LINE.slice(0, 4),
    ...['Nc3', 'Nc6', 'Nb1', 'Ng8', 'Bc4'],
  ]),
];
/** The Stafford as shipped, its set-ups storing their lines. */
const GUIDED = readShippedLesson('stafford');
/** The names of a set-up saved, or found, in a lesson. */
const savedIn = (lesson: string, key: string) => opportunityName({ key, from: 'saved', lesson });
const foundIn = (lesson: string, key: string) => opportunityName({ key, from: 'found', lesson });
const onPlayAs = jest.fn();
let root: Root | undefined;
/** What the hook answered on each render; the latest last. */
const renders: LessonScreenModel[] = [];

function Screen({
  picked,
  side = 'black',
  start,
  pendingMove,
  played,
  opportunity,
}: {
  readonly picked?: Lesson;
  readonly side?: Color;
  readonly start: string[];
  /** A pick's move whose lesson has been loading long enough to say so. */
  readonly pendingMove?: string;
  /** The game played elsewhere it is. */
  readonly played?: PlayedGame;
  /** The opportunity the address opened. */
  readonly opportunity?: string;
}) {
  const index = use(LessonIndexContext);
  const store = useReducer(gameReducer, start, startGame);
  const [{ moves }] = store;
  const guides = useMemo(() => {
    const through = guidesThrough(index, picked?.side ?? side, moves, picked ? [picked] : []);
    const { path } = through;
    if (picked) return { ...through, path: namedPath(path, picked.id) };
    // Before a lesson is picked, the game is in no guide, whatever the index says of its moves.
    const steps = path.steps.map(({ key, picking }) => ({
      key,
      picking,
      guides: [],
      shared: false,
    }));
    return { ...through, path: { ...path, steps } };
  }, [index, picked, side, moves]);
  renders.push(
    useLessonScreen({
      guides,
      side,
      onPlayAs,
      store,
      pending: pendingMove !== undefined,
      pendingMove,
      loading: pendingMove !== undefined,
      played,
      opportunity,
    }),
  );
  return null;
}

/** `Following`'s game on each render; the latest last. */
const followed: GameStore[] = [];
/** The screen as the page shows it, to Black unless told: the lesson, none or one of the samples, follows the game's own moves. */
function Following({
  start,
  opportunity,
  side = 'black',
  lessons = FIXTURE_LESSONS,
}: {
  readonly start: string[];
  readonly opportunity?: string;
  readonly side?: Color;
  /** The lessons of the index it is under, the samples unless a test gives its own. */
  readonly lessons?: Partial<Record<LessonId, Lesson>>;
}) {
  const store = useReducer(gameReducer, start, startGame);
  followed.push(store);
  const [{ moves }] = store;
  const index = use(LessonIndexContext);
  const guides = useMemo(
    () => guidesThrough(index, side, moves, Object.values(lessons)),
    [index, side, moves, lessons],
  );
  renders.push(
    useLessonScreen({
      guides,
      side,
      onPlayAs,
      store,
      pending: false,
      loading: false,
      opportunity,
    }),
  );
  return null;
}

/** The screen after `sans`, at the start (`picked` none) or in the Caro-Kann sample. */
const showAfter = (picked: Lesson | undefined, ...sans: string[]) =>
  showWaiting(undefined, picked, ...sans);

/** As `showAfter`, while the lesson `pendingMove` picked loads. */
const showWaiting = (
  pendingMove: string | undefined,
  picked: Lesson | undefined,
  ...sans: string[]
) => mount(<Screen picked={picked} start={uciLine(...sans)} pendingMove={pendingMove} />);

/** Renders `screen` in a new root, under the fixture's lesson index unless a test gives its own. */
const mount = (screen: ReactElement, index: LessonIndex<LessonId> = FIXTURE_INDEX) =>
  act(async () => {
    root = createRoot();
    root.render(<LessonIndexContext value={index}>{screen}</LessonIndexContext>);
  });

const shown = () => renders[renders.length - 1];

/** The opened guide, which must show all of it, as Explore does, or its branches, as Practice does. */
function openedAs<As extends OpenedOpportunity['shown']>(as: As) {
  const opened = shown().opportunities!.opened;
  expect(opened?.shown).toBe(as);
  return opened as Extract<OpenedOpportunity, { shown: As }>;
}
/** The moves of the replies Practice lists of the opened guide. */
const practiced = () => openedAs('branches').replies.map(({ move }) => move);
/** The marks of those replies. */
const passed = () => openedAs('branches').replies.flatMap(({ mark }) => mark ?? []);
const practicedUcis = () => practiced().map(({ uci }) => uci);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  jest.useRealTimers();
  await act(async () => root?.unmount());
  root = undefined;
  renders.length = 0;
  followed.length = 0;
  onPlayAs.mockClear();
  mockFetchIfStale.mockClear();
  mockDownload = true;
  mockUseFinder.mockClear();
  mockPush.mockClear();
  mockSignedIn = false;
  mockPerson = undefined;
  mockSettings.profile = undefined;
  mockTrained = undefined;
  mockProgress = {};
  mockFetch.mockImplementation(async () => {});
  mockLichessShares.mockReset();
});

describe('useLessonScreen', () => {
  it('shows the openings of the side at the start, each row keeping where it leads', async () => {
    await showAfter(undefined);
    const { header, moves, board, stepper, review, title } = shown();
    expect(header.place).toEqual({ name: 'Openings' });
    expect(header.placeLink?.href).toEqual({ pathname: '/openings', params: {} });
    expect(title).toBe('Openings · Opening Night');
    expect(moves).toMatchObject({ heading: 'first move', owner: 'White' });
    expect(moves!.candidates.every(moves!.leadsAlways)).toBe(true);
    expect(moves!.candidates.map((row) => moves!.leadsTo(row))).toContain('Caro-Kann Defence');
    // The openings list without counts, so none are asked of lichess.
    expect(mockLichessShares.mock.lastCall?.[2]).toBe(false);
    expect(stepper).toEqual({ san: undefined, ply: 0, started: false });
    expect(review.offered).toBe(false);
    // Until a line picks a lesson, the name bars' discs swap the side.
    board.onSwap!();
    expect(onPlayAs).toHaveBeenCalledWith('white');
  });

  it.each([true, false])(
    "loads a pointed row's lesson, or a picked-up piece's, only where they download (%s)",
    async (download) => {
      mockDownload = download;
      await showAfter(undefined);
      const { board, moves } = shown();
      const askedBy = async (report: () => void) => {
        mockFetchIfStale.mockClear();
        await act(async () => report());
        return mockFetchIfStale.mock.calls.flatMap(([, ids]) => ids);
      };
      const lessons = download ? ['caro-kann'] : [];
      expect(await askedBy(() => moves!.onPoint('e2e4'))).toEqual(lessons);
      // Downloaded or not, the row is previewed.
      expect(shown().moves?.pointed).toBe('e2e4');
      expect(await askedBy(() => board.board.onDrag!({ from: 'e2' }))).toEqual(lessons);
      expect(await askedBy(() => board.board.onDrag!(null))).toEqual([]);
    },
  );

  it('loads the shared file with a pointed lesson whose first position other guides have', async () => {
    const index = lessonIndex(MEETING_AT_FIRST) as LessonIndex<LessonId>;
    await mount(<Screen side="white" start={uciLine('e4', 'e5', 'Nf3')} />, index);
    mockFetchIfStale.mockClear();
    await act(async () => shown().moves!.onPoint('b8c6'));
    expect(mockFetchIfStale.mock.calls.map(([, asked]) => asked)).toEqual([['italian'], 'white']);
  });

  it("shows the lesson's line once picked, leaving where rows lead to the idea, with no swap", async () => {
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4');
    const { header, moves, board, idea, learner, scoresheet, review } = shown();
    expect(header.place).toStrictEqual({ name: 'Caro-Kann Defence', parent: undefined });
    expect(header.placeLink?.href).toMatchObject({ params: { lesson: 'caro-kann' } });
    expect(moves).toMatchObject({ heading: 'Your candidates', owner: undefined });
    expect(moves!.candidates.some(moves!.leadsAlways)).toBe(false);
    expect(board.onSwap).toBeUndefined();
    expect(board.rival.name).toBe('White');
    expect(board.rival.detail).toMatch(/^The guide's moves, then /);
    // An unfinished game's review ends it as the side to move resigning.
    expect(review.button.resigns).toBe('black');
    expect(learner).toBe('black');
    expect(idea?.title).toBe('The idea');
    expect(scoresheet.ply).toBe(3);
  });

  it('starts over from the start when the header passes its press event', async () => {
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4');
    const onRestart = shown().header.onRestart as (event: unknown) => void;
    await act(async () => onRestart({ type: 'press' }));
    expect(shown().board.game.moves).toEqual([]);
  });

  it('names in the idea where the row pointed at leads', async () => {
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4', 'd5');
    const { moves } = shown();
    const row = moves!.candidates.find((candidate) => moves!.leadsTo(candidate))!;
    await act(async () => moves!.onPoint(row.move.uci));
    expect(shown().idea).toMatchObject({ title: `If ${row.san}`, leadsTo: moves!.leadsTo(row) });
  });

  it("shows the other side's guide in Explore, and asks for nothing of it in Practice", async () => {
    const line = ['d4', 'd5', 'Bf4', 'c5'];
    const london = guideLesson('london', 'white', [...line, 'e3']);
    const antiLondon = {
      ...guideLesson('anti-london', 'black', [...line, 'e3', 'Nc6'], [...line, 'e4', 'dxe4']),
      title: 'Anti-London',
      sources: [{ title: 'Anti-London', author: 'Someone', url: 'https://example.com/anti' }],
    };
    const lessons = [london, antiLondon] as const;
    const index = lessonIndex(lessons) as LessonIndex<LessonId>;
    mockFacing.mockReturnValue(facingParts(lessons, index));
    await mount(<Screen picked={london} side="white" start={uciLine(...line)} />, index);
    expect(mockFacing).toHaveBeenCalledWith(['anti-london']);
    expect(shown().moves!.facingRows.map(({ san, under }) => [san, under])).toEqual([
      ['e4', "Black's guide: Anti-London"],
    ]);
    expect(shown().sources.map(({ title }) => title)).toContain('Anti-London');

    mockFacing.mockClear();
    await act(async () => shown().settings.onMode('practice'));
    expect(mockFacing).not.toHaveBeenCalled();
    expect(shown().moves?.facingRows ?? []).toEqual([]);
    expect(shown().sources.map(({ title }) => title)).not.toContain('Anti-London');
    mockFacing.mockReset();
  });

  it("keeps what the other side's guides say while a move to one more loads it", async () => {
    const line = ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6'];
    const titled = (id: string, title: string, ...lines: string[][]) => ({
      ...guideLesson(id, 'black', ...lines),
      title,
    });
    const london = guideLesson('london', 'white', [...line, 'Nf3']);
    // The second one gets to the position after 3...e6 by another order of moves.
    const lessons = [
      london,
      titled('anti-london', 'Anti-London', [...line, 'c3']),
      titled('slav', 'Slav', ['d4', 'Nf6', 'Bf4', 'e6', 'e3', 'd5', 'Nc3']),
    ] as const;
    const index = lessonIndex(lessons) as LessonIndex<LessonId>;
    const both = facingParts(lessons, index);
    const { slav: _slav, ...one } = both;
    mockFacing.mockImplementation((ids) => (ids.length === 1 ? one : undefined));
    const facingSans = () => shown().moves!.facingRows.map(({ san }) => san);
    await mount(
      <Screen picked={london} side="white" start={uciLine(...line.slice(0, 5))} />,
      index,
    );
    expect(mockFacing).toHaveBeenLastCalledWith(['anti-london']);

    await act(async () => shown().moves!.onPlay(shown().moves!.candidates[0]));
    expect(mockFacing).toHaveBeenLastCalledWith(['anti-london', 'slav']);
    expect(facingSans()).toEqual(['c3']);

    mockFacing.mockReturnValue(both);
    await act(async () => shown().moves!.onPoint('g1f3'));
    expect(facingSans()).toEqual(['c3', 'Nc3']);
    mockFacing.mockReset();
  });

  it('lists opportunities in Explore, running the finder from where the learner asks', async () => {
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4');
    const { finder } = shown().opportunities!;
    expect(finder).toMatchObject({ from: 'none', source: { from: 'maia', rating: 1500 } });
    expect(mockUseFinder).toHaveBeenLastCalledWith(undefined);
    await act(async () => finder.onFind());
    expect(shown().opportunities!.finder).toMatchObject({ from: 'here' });
    expect(mockUseFinder).toHaveBeenLastCalledWith({
      line: uciLine('e4', 'c6', 'd4'),
      side: 'black',
      source: { from: 'maia', rating: 1500 },
      lesson: CARO_KANN,
    });
  });

  it('runs the finder before a lesson is picked, keeps its open guide in the one its line picks, and its run back at the start', async () => {
    const line = uciLine('e4', 'c6', 'f3', 'd5', 'Nh3');
    const off: string[] = [];
    const key = keyAfter('e4', 'c6', 'f3', 'd5');
    const show = (picked?: Lesson, opportunity?: string, side?: Color) =>
      act(async () => {
        root ??= createRoot();
        root.render(
          <LessonIndexContext value={FIXTURE_INDEX}>
            <Screen picked={picked} side={side} start={off} opportunity={opportunity} />
          </LessonIndexContext>,
        );
      });
    const setup = {
      line: line.slice(0, 4),
      mistakes: [{ uci: line[4], share: 0.2, cost: 0.3 }],
      reach: 1,
      payoff: 0.1,
      trapped: 0.2,
      gain: 0.5,
      score: 0.1,
      before: 0.5,
      entering: 0,
    };
    const run: SetupRun = { line: off, setups: [setup], running: false };
    const none: SetupRun = { line: [], setups: [], running: false };
    mockUseFinder.mockImplementation((ask) => (ask ? run : none));
    await show();
    await act(async () => shown().opportunities!.finder.onFind());
    const ask = mockUseFinder.mock.lastCall![0];
    expect(ask).toMatchObject({ line: off, side: 'black' });
    // Nothing to save it under yet.
    expect(shown().opportunities!.finder).toMatchObject({ from: 'here', onSave: undefined });
    shown().opportunities!.onGuide(key, 'found');
    const name = foundIn('openings-black', key);
    expect(mockPush).toHaveBeenLastCalledWith(opportunityHref(name, off, off.length, 'black'));
    await show(undefined, name);
    expect(shown().opportunities!.opened).toMatchObject({ guide: { key }, bookmark: undefined });
    const measured = mockUseMeasure.mock.lastCall![0];
    expect(measured).toBeDefined();
    // Another lesson starts with no run, but shows the guide opened into it.
    await show(CARO_KANN, name);
    expect(mockUseFinder).toHaveBeenLastCalledWith(undefined);
    expect(shown().opportunities).toMatchObject({
      finder: { from: 'none' },
      opened: { guide: { key }, bookmark: { tip: 'Save' } },
    });
    // Picking the lesson doesn't start its measure again.
    expect(mockUseMeasure).toHaveBeenLastCalledWith(measured);
    // Another lesson of the side would save it as its own.
    await show(FIXTURE_LESSONS.slav, name, 'black');
    expect(shown().opportunities!.opened).toBeUndefined();
    // It is Black's: White has none to open or measure.
    await show(undefined, name, 'white');
    expect(shown().opportunities!.opened).toBeUndefined();
    expect(mockUseMeasure).toHaveBeenLastCalledWith(undefined);
    await show();
    // The same ask, which `useSetupFinder` keeps its deeper searches by.
    expect(mockUseFinder.mock.lastCall![0]).toBe(ask);
    expect(shown().opportunities!.finder.from).toBe('here');
    mockUseFinder.mockImplementation(() => none);
  });

  it("saves a mark in each lesson of the position that lacks it, though its row shows another's", async () => {
    const line = uciLine(...MEETING_LINE.slice(0, 6));
    const key = keyAfter(...MEETING_LINE.slice(0, 6));
    mockProgress = withMark({}, 'boden-kieseritzky', 'seen', key);
    mockFetch.mockClear();
    await mount(<Following start={line} side="white" lessons={MEETING_LESSONS} />, MEETING_INDEX);
    // Its own mark is what makes the Italian studied (`touched`).
    const marked = mockFetch.mock.calls.filter(([endpoint]) => endpoint === addMark);
    expect(marked).toContainEqual([addMark, { lesson: 'italian', key, mark: 'seen' }]);
    expect(marked).not.toContainEqual([
      addMark,
      expect.objectContaining({ lesson: 'boden-kieseritzky' }),
    ]);
  });

  it('goes on with the moves of the guide its moves lead to, marking them seen in it', async () => {
    const line = uciLine(...MEETING_LINE.slice(0, 6));
    mockFetch.mockClear();
    await mount(<Following start={line} side="white" lessons={MEETING_LESSONS} />, MEETING_INDEX);
    expect(shown().header.place).toMatchObject({ name: 'italian' });
    expect(shown().moves!.candidates.map(({ move }) => move.uci)).toEqual(
      uciLine(...MEETING_LINE).slice(6, 7),
    );
    // The line of the lesson left ends here, but the page shows this one's.
    const key = keyAfter(...MEETING_LINE.slice(0, 6));
    expect(mockFetch).toHaveBeenCalledWith(addMark, { lesson: 'italian', key, mark: 'seen' });
    const left = expect.objectContaining({ lesson: 'boden-kieseritzky' });
    expect(mockFetch).not.toHaveBeenCalledWith(addMark, left);
    // Stepping back shows the lesson the game was in there.
    await act(async () => followed.at(-1)![1]({ type: 'goto', ply: 5 }));
    expect(shown().header.place).toMatchObject({ name: 'boden-kieseritzky' });
    // A link names the lesson the whole game leads to, whose address keeps its moves.
    expect(shown().share.href).toEqual(positionHref(line, 5, 'white', 'italian'));
  });

  it("goes on counting a person's games in the guide the game goes on in", async () => {
    playAgainst(profileOf(game('black', ...MEETING_LINE)));
    const line = uciLine(...MEETING_LINE);
    await mount(
      <Following start={line.slice(0, 7)} side="white" lessons={MEETING_LESSONS} />,
      MEETING_INDEX,
    );
    const first = () => shown().moves!.candidates[0];
    expect(shown().header.place).toMatchObject({ name: 'italian' });
    expect(first()).toMatchObject({ move: { uci: line[7] }, theirGames: 1 });
    await act(async () => followed.at(-1)![1]({ type: 'goto', ply: 5 }));
    expect(shown().header.place).toMatchObject({ name: 'boden-kieseritzky' });
    expect(first()).toMatchObject({ move: { uci: line[5] }, theirGames: 1 });
  });

  it('tells a clean run its line is complete where the game goes on in another lesson', async () => {
    await mount(<Following start={[]} side="white" lessons={MEETING_LESSONS} />, MEETING_INDEX);
    await act(async () => shown().settings.onMode('practice'));
    const line = uciLine(...MEETING_LINE);
    const play = (uci: string) => act(async () => followed.at(-1)![1]({ type: 'move', uci }));
    for (const uci of line.slice(0, 5)) await play(uci);
    expect(shown().headline.title).not.toBe('Line complete.');
    await play(line[5]);
    expect(shown().header.place).toMatchObject({ name: 'italian' });
    expect(shown().headline.title).toBe('Line complete.');
    // Passed in the guide whose line ends here, whose move led here, not the one that goes on.
    const passed = { key: keyAfter(...MEETING_LINE.slice(0, 6)), mark: 'passed' };
    expect(mockFetch).toHaveBeenCalledWith(addMark, { lesson: 'boden-kieseritzky', ...passed });
    expect(mockFetch).not.toHaveBeenCalledWith(addMark, { lesson: 'italian', ...passed });
    await play(line[6]);
    expect(shown().headline.title).not.toBe('Line complete.');
  });

  it.each([
    { by: "the guide's own move", sans: ['e4', 'd5', 'Nf3', 'e5'], completes: true },
    { by: "a move the guide doesn't have", sans: ['e4', 'e5', 'Nf3', 'd5'], completes: false },
  ])('tells and passes a line a clean run ends by $by: $completes', async ({ sans, completes }) => {
    const lessons = {
      'tennison-gambit': guideLesson('tennison-gambit', 'white', ['e4', 'd5', 'Nf3', 'e5']),
      italian: MEETING_LESSONS.italian,
    };
    const index = lessonIndex(Object.values(lessons)) as LessonIndex<LessonId>;
    await mount(<Following start={[]} side="white" lessons={lessons} />, index);
    await act(async () => shown().settings.onMode('practice'));
    mockFetch.mockClear();
    for (const uci of uciLine(...sans))
      await act(async () => followed.at(-1)![1]({ type: 'move', uci }));
    expect(shown().header.place).toMatchObject({ name: 'tennison-gambit' });
    expect(shown().headline.title).toBe(completes ? 'Line complete.' : 'End of this line.');
    const passes = mockFetch.mock.calls.filter(
      ([endpoint, args]) => endpoint === addMark && (args as { mark: string }).mark === 'passed',
    );
    expect(passes).toHaveLength(completes ? 1 : 0);
  });

  // The Lucchini Gambit's move, listed in the Open Game's guide, which doesn't recommend it.
  it.each([
    [['e4', 'e5', 'Bc4', 'Bc5', 'Nf3', 'Nc6', 'd3'], 'Giuoco Piano'],
    [['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3'], 'Openings'],
  ])("lists another guide's book move as one after %j", async (sans, name) => {
    const lessons = {
      'open-game': readShippedLesson('open-game'),
      lucchini: readShippedLesson('lucchini'),
    };
    const start = uciLine(...sans);
    const index = INDEX_FILE as LessonIndex<LessonId>;
    await mount(<Following start={start} lessons={lessons} />, index);
    expect(shown().header.place).toMatchObject({ name });
    const { candidates, book } = shown().moves!;
    expect(candidates.map(({ move }) => move.uci)).toContain('f7f5');
    expect(book.get('f7f5')).toBe('book');
  });

  it('names and marks a position stepped back to in the lesson the game was in there', async () => {
    const line = uciLine(...MEETING_LINE);
    mockFetch.mockClear();
    const guides = meetingGuides(line);
    function Kept() {
      const store = useReducer(gameReducer, startGame(line, 5));
      const asks = { side: 'white' as const, onPlayAs, pending: false, loading: false };
      renders.push(useLessonScreen({ guides, store, ...asks }));
      return null;
    }
    await mount(<Kept />, MEETING_INDEX);
    expect(shown().header.place).toMatchObject({ name: 'boden-kieseritzky' });
    const key = keyAfter(...MEETING_LINE.slice(0, 5));
    expect(mockFetch).toHaveBeenCalledWith(addMark, {
      lesson: 'boden-kieseritzky',
      key,
      mark: 'seen',
    });
    const inShown = expect.objectContaining({ lesson: 'italian' });
    expect(mockFetch).not.toHaveBeenCalledWith(addMark, inShown);
  });

  it('opens an opportunity at its own address, so Back returns to the game', async () => {
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4');
    const line = uciLine('e4', 'c6', 'd4', 'd5');
    shown().opportunities!.onOpen(line, 'cue');
    expect(mockPush).toHaveBeenCalledWith(
      opportunityHref('cue', line, line.length, 'black', 'caro-kann'),
    );
  });

  it('opens a guide at its own address with the whole game where it is', async () => {
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4', 'd5');
    const played = uciLine('e4', 'c6', 'd4', 'd5');
    await act(async () => shown().scoresheet.onGoto(3));
    shown().opportunities!.onGuide('setup');
    expect(mockPush).toHaveBeenLastCalledWith(
      opportunityHref('setup', played, 3, 'black', 'caro-kann'),
    );
  });

  it("takes the game to an opened opportunity's rows by the game's own moves, stepping where it holds them", async () => {
    const setup = keyAfter(...BC5);
    await mount(<Screen picked={GUIDED} start={uciLine(...START)} opportunity={setup} />);
    const opened = () => openedAs('all');
    expect(opened()).toMatchObject({ guide: { key: setup }, place: { route: false } });
    const meters = opened().meters;
    expect(meters.reach).toBeGreaterThan(0);
    // Past the game's moves: a game having played the line.
    const mistake = uciLine(...BC5, 'Bg5', 'Nxe4');
    await act(async () => opened().onJump(mistake.slice(BC5.length)));
    expect(shown().board.game.moves).toEqual(mistake);
    // The board played through 6.Bg5's answer: its branch opens.
    expect([...opened().place.reached]).toEqual([mistake[BC5.length]]);
    // The candidates carry the trap's next step: White's replies there, with their costs.
    const steps = shown().moves!.steps!;
    expect([...steps.values()].every(({ kind }) => kind === 'reply')).toBe(true);
    expect(steps.size).toBeGreaterThan(0);
    // Into its lines, the meters stay, read from where the learner enters it.
    expect(opened().meters).toEqual({ ...meters, reach: 1 });
    // On them: a step back, keeping the moves after it.
    await act(async () => opened().onJump([]));
    expect(shown().board.game.moves).toEqual(mistake);
    expect(shown().board.game.ply).toBe(BC5.length);
    // Stepped back, the board's line no longer plays through it.
    expect(opened().place.reached.size).toBe(0);
    opened().onBack();
    expect(mockClose).toHaveBeenCalled();
    // Explore's candidates carry the steps here; Practice tests the answers they name, so its carry none.
    expect(shown().moves!.steps!.size).toBeGreaterThan(0);
    // The review knows the mode the game was played in: only Practice's is retry first.
    expect(shown().review.button.href).toHaveProperty('params.mode', 'explore');
    await act(async () => shown().settings.onMode('practice'));
    expect(shown().moves!.steps).toEqual(new Map());
    expect(shown().review.button.href).toHaveProperty('params.mode', 'practice');
  });

  describe('a saved set-up', () => {
    /** Off the Stafford's guide: 3...d6, where 4.Nxf7? Kxf7 gives a knight away. */
    const SAN = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nxf7', 'Kxf7'];
    const NXF7 = uciLine(...SAN);
    const SEED: SavedSetup = {
      line: NXF7.slice(0, 6),
      source: { from: 'maia', rating: 1500 },
      reach: 0.4,
      trapped: 0.05,
      gain: 0.5,
      lines: [{ uci: NXF7[6], share: 0.05, cost: 0.3, answer: NXF7[7] }],
      measured: false,
    };
    const key = keyAfter('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6');
    /** Its measure: 4.Nxf7 at 10%, answered 4...Kxf7 and won. */
    const MEASURED: Setup = {
      line: NXF7.slice(5, 6),
      mistakes: [{ uci: NXF7[6], share: 0.1, cost: 0.3 }],
      reach: 1,
      payoff: 0.1,
      trapped: 0.1,
      gain: 0.7,
      score: 0.1,
      before: 0.5,
      entering: 0,
      lines: {
        replies: [
          {
            uci: NXF7[6],
            share: 0.1,
            weight: 1,
            cost: 0.3,
            then: { end: { kind: 'won', score: 0.9 }, uci: NXF7[7] },
          },
        ],
      },
    };
    /** The whole measure that found `setup`. */
    const measureOf = (setup: Setup): SetupMeasureRun => ({
      setup,
      walked: { lines: setup.lines! },
      whole: true,
      running: false,
    });
    const open = (saved: SavedSetup) => {
      mockSaved = { stafford: [saved] };
      const start = NXF7.slice(0, 5);
      return mount(<Screen picked={GUIDED} start={start} opportunity={savedIn('stafford', key)} />);
    };
    afterEach(() => {
      mockSaved = undefined;
      mockUseMeasure.mockReset().mockImplementation(() => mockUnmeasured);
      mockFetch.mockClear();
    });

    it('opens its guide from its own lines, measures it, and keeps the whole measure', async () => {
      await open(SEED);
      const opened = openedAs('all');
      expect(opened.guide).toMatchObject({ key, entering: { san: 'd6' } });
      expect(opened.meters).toEqual({ reach: 0.4, share: 0.05, gain: 0.5 });
      expect(opened.bookmark?.tip).toBe('Remove from saved');
      expect(mockUseMeasure).toHaveBeenLastCalledWith(
        expect.objectContaining({ line: SEED.line, source: SEED.source }),
      );
      mockUseMeasure.mockReturnValue(measureOf(MEASURED));
      await open(SEED);
      expect(openedAs('all').meters).toEqual({ reach: 0.4, share: 0.1, gain: 0.7 });
      const [kept, args] = mockFetch.mock.calls.find(([endpoint]) => endpoint === keepMeasure)!;
      expect(kept).toBe(keepMeasure);
      expect(args).toMatchObject({ lesson: 'stafford', measured: { measured: true, gain: 0.7 } });
      // Opened at the start, its measure waits for its lesson, whose guide it reads.
      mockFetch.mockClear();
      mockUseMeasure.mockReturnValue(mockUnmeasured);
      mockHome = () => ({ loading: true });
      mockSaved = { slav: [SEED] };
      const show = () => mount(<Following start={[]} opportunity={savedIn('slav', key)} />);
      await show();
      expect(mockUseMeasure).toHaveBeenLastCalledWith(undefined);
      expect(shown().opportunities!.opened!.measure).toMatchObject({ running: true });
      mockUseMeasure.mockReturnValue(measureOf(MEASURED));
      mockHome = sampleHome;
      await show();
      expect(mockUseMeasure.mock.lastCall![0]!.lesson).toBe(FIXTURE_LESSONS.slav);
      expect(mockFetch).toHaveBeenCalledWith(
        keepMeasure,
        expect.objectContaining({ lesson: 'slav' }),
      );
      mockUseMeasure.mockReturnValue(mockUnmeasured);
    });

    it("goes on with a save's measure where starting over leaves its lesson, and keeps it there", async () => {
      const line = uciLine('d4', 'd5');
      const c4 = uci('d4', 'd5', 'c4');
      const lines = [{ uci: c4, share: 0.5, cost: 0.3 }];
      mockSaved = { slav: [{ ...SEED, line, lines }] };
      await mount(
        <Following start={[...line, c4]} opportunity={savedIn('slav', keyAfter('d4', 'd5'))} />,
      );
      const measuredIn = () => mockUseMeasure.mock.lastCall![0]!.lesson;
      const slav = measuredIn();
      expect(slav!.id).toBe('slav');
      await act(async () => shown().header.onRestart!());
      expect(shown().header.place).toMatchObject({ name: 'Openings' });
      expect(measuredIn()).toBe(slav);
      const then = {
        end: { kind: 'won', score: 0.9 },
        uci: uci('d4', 'd5', 'c4', 'dxc4'),
      } as const;
      const replies = [{ uci: c4, share: 0.1, weight: 1, cost: 0.3, then }];
      const setup = { ...MEASURED, line: line.slice(1), lines: { replies } };
      mockUseMeasure.mockReturnValue(measureOf(setup));
      await act(async () => shown().settings.onMode('practice'));
      expect(mockFetch).toHaveBeenCalledWith(
        keepMeasure,
        expect.objectContaining({ lesson: 'slav' }),
      );
      mockUseMeasure.mockReturnValue(mockUnmeasured);
    });

    it("lists its moves among either side's, each saying what it does, in Explore alone", async () => {
      const show = (sans: string[], saved = SEED) =>
        act(async () => {
          mockSaved = { stafford: [saved] };
          // A new game each time: the store starts from `sans` once.
          root?.unmount();
          root = createRoot();
          root.render(
            <LessonIndexContext value={FIXTURE_INDEX}>
              <Screen picked={GUIDED} start={sans} />
            </LessonIndexContext>,
          );
        });
      const listed = () => {
        const moves = shown().moves!;
        return shownRows(moves).map(({ move }) => [move.uci, moves.steps?.get(move.uci)?.kind]);
      };
      // 3...d6, the saved set-up's way in, isn't the guide's.
      await show(NXF7.slice(0, 5));
      expect(listed()).toContainEqual([NXF7[5], 'enters']);
      // At its set-up, White's mistake, among White's likely replies.
      await show(NXF7.slice(0, 6));
      expect(listed()).toContainEqual([NXF7[6], 'reply']);
      expect(shown().moves).toMatchObject({ owner: 'White' });
      // Its share is the save's own source's guess, not the lesson's games, and it is pointed out.
      expect(shown().moves!.steps!.get(NXF7[6])).toMatchObject({
        among: [{ share: 0.05, sharedBy: SEED.source }],
      });
      expect([...shown().moves!.opportunities]).toEqual([NXF7[6]]);
      // So is one whose answer isn't measured yet, which the lesson the board plays doesn't mark.
      const [{ answer: _answer, ...unanswered }] = SEED.lines;
      await show(NXF7.slice(0, 6), { ...SEED, lines: [unanswered] });
      expect([...shown().moves!.opportunities]).toEqual([NXF7[6]]);
      // Past its set-up, the answer that punishes 4.Nxf7.
      await show(NXF7.slice(0, 7));
      expect(listed()).toContainEqual([NXF7[7], 'answer']);
      // Off the guide, before Stockfish lists any move, the list is the learner's, not Stockfish's.
      expect(shown().moves).toMatchObject({ heading: 'Your candidates', owner: undefined });
      // Its rows get Stockfish's verdicts, as the guide's do.
      expect(shown().moves?.verdicts).toBeDefined();
      await act(async () => shown().settings.onMode('practice'));
      expect(shown().moves?.steps?.size ?? 0).toBe(0);
    });

    it("says nothing of the lesson's own trap where the open save's measure found none", async () => {
      const at = keyAfter(...BC5);
      const mistake = { uci: uci(...BC5, 'Bg5'), share: 0.1, cost: 0.3 };
      const cleared = { ...SEED, line: uciLine(...BC5), lines: [mistake], measured: true };
      mockSaved = { stafford: [{ ...cleared, trapped: 0, gain: 0 }] };
      const stepOf = async (opportunity?: string) => {
        await act(async () => root?.unmount());
        await mount(
          <Screen picked={GUIDED} start={uciLine(...BC5).slice(0, -1)} opportunity={opportunity} />,
        );
        return shown().moves!.steps!.get(uci(...BC5));
      };
      const oddsOf = (step?: TrapStep) => (step && 'odds' in step ? step.odds : undefined)!;
      const set = await stepOf();
      expect(set).toMatchObject({ kind: 'enters' });
      // It leads on to the lesson's later traps, named and counted without this one.
      const past = await stepOf(savedIn('stafford', at));
      expect(openedAs('all').guide.cause).toBeUndefined();
      expect(past).toMatchObject({ kind: 'leads' });
      const { chance, traps } = oddsOf(past);
      expect(chance).toBeGreaterThan(0);
      expect(chance).toBeLessThan(oddsOf(set).chance);
      expect(traps.map(({ name }) => name)).not.toContain('Pin that backfires');
    });

    it("keeps a finder's set-up open once its run no longer lists it", async () => {
      const show = () =>
        act(async () => {
          root ??= createRoot();
          root.render(
            <LessonIndexContext value={FIXTURE_INDEX}>
              <Screen
                picked={GUIDED}
                start={NXF7.slice(0, 5)}
                opportunity={foundIn('stafford', key)}
              />
            </LessonIndexContext>,
          );
        });
      const run = { line: NXF7.slice(0, 5), setups: [MEASURED], running: true };
      mockUseFinder.mockReturnValue(run);
      await show();
      expect(shown().opportunities!.opened).toMatchObject({
        guide: { key },
        bookmark: { tip: 'Save' },
      });
      // Its numbers sharpened past the run's limits.
      mockUseFinder.mockReturnValue({ ...run, setups: [] });
      await show();
      expect(shown().opportunities!.opened?.guide.key).toBe(key);
      mockUseFinder.mockReturnValue({ line: [], setups: [], running: false });
    });

    it('keeps open, as found again, one forgotten that its finder still lists', async () => {
      const run = { line: NXF7.slice(0, 5), setups: [MEASURED], running: false };
      mockUseFinder.mockReturnValue(run);
      for (const [rating, renamed] of [
        [1500, [[foundIn('stafford', key)]]],
        // The finder's is another opponent's: not the one forgotten.
        [1100, []],
      ] as const) {
        mockRename.mockClear();
        await open({ ...SEED, source: { from: 'maia', rating }, measured: true });
        shown().opportunities!.opened!.bookmark!.onPress!();
        expect(mockFetch).toHaveBeenLastCalledWith(unsaveSetup, { lesson: 'stafford', key });
        expect(mockRename.mock.calls).toEqual(renamed);
      }
      mockUseFinder.mockReturnValue({ line: [], setups: [], running: false });
    });

    it('names whose replies its guide lists: who it was saved against, not who is played now', async () => {
      const named = async (source: ReplySource) => {
        await open({ ...SEED, source, measured: true });
        return shown().opportunities!.opened!.person?.name;
      };
      expect(await named(NED)).toBe('Ned');
      playAgainst(newProfile({ site: 'lichess', name: 'Ann' }));
      expect(await named(NED)).toBe('Ned');
      // The same person too, by the games it was measured with.
      playAgainst({ ...newProfile(NED), speed: 'blitz' });
      await mount(
        <Screen picked={GUIDED} start={uciLine(...BC5)} opportunity={keyAfter(...BC5)} />,
      );
      expect(shown().opportunities!.opened!.person).toMatchObject({ name: 'Ned', speed: 'blitz' });
      await named({ ...NED, speed: 'rapid' });
      expect(shown().opportunities!.opened!.person).toMatchObject({ name: 'Ned', speed: 'rapid' });
      playAgainst(newProfile({ site: 'lichess', name: 'Ann' }));
      expect(await named({ from: 'maia', rating: 1500 })).toBeUndefined();
      expect(await named({ from: 'lichess', band: 1400 })).toBeUndefined();
      // A lesson's own counts the games of who is played now.
      await mount(
        <Screen picked={GUIDED} start={uciLine(...BC5)} opportunity={keyAfter(...BC5)} />,
      );
      expect(shown().opportunities!.opened!.person?.name).toBe('Ann');
    });

    it('asks no measure once measured', async () => {
      await open({ ...SEED, measured: true, revision: MEASURE_REVISION });
      expect(mockUseMeasure).toHaveBeenLastCalledWith(undefined);
      expect(shown().opportunities!.opened!.guide.key).toBe(key);
    });

    it.each([
      ['a trap', 0.05, false],
      ['no trap', 0, true],
    ])(
      "shows and practices an outdated save's old measure, of %s, where no new one comes",
      async (_, trapped, noTrap) => {
        // The person it was saved against was removed.
        await open({ ...SEED, source: NED, trapped, gain: 0, measured: true });
        expect(mockUseMeasure).toHaveBeenLastCalledWith(expect.objectContaining({ source: NED }));
        expect(openedAs('all').meters).toMatchObject({ share: trapped });
        expect(!openedAs('all').guide.cause).toBe(noTrap);
        await act(async () => shown().settings.onMode('practice'));
        expect(practiced().map(({ san }) => san)).toEqual(['Nxf7']);
        expect(mockFetch).not.toHaveBeenCalledWith(keepMeasure, expect.anything());
      },
    );

    it("goes on with an outdated save's old measure where its lesson fails to load", async () => {
      mockHome = () => ({ loading: false });
      mockUseMeasure.mockImplementation((ask) => (ask ? measureOf(MEASURED) : mockUnmeasured));
      mockSaved = { slav: [{ ...SEED, trapped: 0.05, gain: 0, measured: true }] };
      await mount(<Following start={[]} opportunity={savedIn('slav', key)} />);
      expect(openedAs('all')).toMatchObject({ meters: { share: 0.05 }, measure: undefined });
      await act(async () => shown().settings.onMode('practice'));
      expect(practiced().map(({ san }) => san)).toEqual(['Nxf7']);
      expect(mockFetch).not.toHaveBeenCalledWith(keepMeasure, expect.anything());
    });

    it('practices inside its guide once measured: the replies its source plays 10% or more', async () => {
      const [nf3, qe2] = [uci(...SAN.slice(0, 6), 'Nf3'), uci(...SAN.slice(0, 6), 'Qe2')];
      await open({
        ...SEED,
        lines: [
          { uci: nf3, share: 0.8, best: true },
          { ...SEED.lines[0], share: 0.15 },
          { uci: qe2, share: 0.05 },
        ],
        measured: true,
      });
      await act(async () => shown().settings.onMode('practice'));
      expect(practiced().map(({ san }) => san)).toEqual(['Nf3', 'Nxf7']);
    });

    it("ends the opponent's name in their own rating only while the trained person plays", async () => {
      playAgainst(profileOf(game('white', 'd4', 'd5')));
      mockTrained = { games: 60, version: TRAINING_VERSION };
      await open({
        ...SEED,
        lines: [
          { ...SEED.lines[0], share: 0.6 },
          { uci: uci(...SAN.slice(0, 6), 'Nf3'), share: 0.4, best: true },
        ],
        measured: true,
      });
      const bar = () => [shown().strengthRated, shown().board.rival.detail];
      expect(bar()).toEqual([true, expect.stringMatching(/ · rated$/)]);
      // The guide's moves play in Practice inside it, then the level does.
      await act(async () => shown().settings.onMode('practice'));
      expect(bar()).toEqual([undefined, "The guide's moves, then plays like a"]);
      await act(async () => shown().settings.onMode('explore'));
      expect(bar()).toEqual([true, expect.stringMatching(/ · rated$/)]);
    });

    it('practices inside a found one opened before a lesson is picked, once measured', async () => {
      const start = NXF7.slice(0, 5);
      const run = { line: start, setups: [MEASURED], running: false };
      mockUseFinder.mockReturnValue(run);
      mockUseMeasure.mockReturnValue(measureOf(MEASURED));
      await mount(<Screen start={start} opportunity={foundIn('openings-black', key)} />);
      await act(async () => shown().settings.onMode('practice'));
      expect(practiced().map(({ san }) => san)).toEqual(['Nxf7']);
      mockUseFinder.mockReturnValue({ line: [], setups: [], running: false });
      mockUseMeasure.mockReturnValue(mockUnmeasured);
    });

    it('keeps its guide into a lesson the game gets to past it by another order', async () => {
      // 1.d4 c6 is on no line of the Caro-Kann's, which 2.e4 gets to.
      const line = uciLine('d4', 'c6');
      const e4 = uci('d4', 'c6', 'e4');
      mockSaved = { slav: [{ ...SEED, line, lines: [{ uci: e4, share: 1 }], measured: true }] };
      const at = keyAfter('d4', 'c6');
      await mount(<Following start={[...line, e4]} opportunity={savedIn('slav', at)} />);
      expect(shown().header.place).toMatchObject({ name: 'Caro-Kann Defence' });
      expect(shown().opportunities!.opened?.guide.key).toBe(at);
    });

    it('keeps its guide into the next lesson by another order, its walk alone ending its lines', async () => {
      // The Boden-Kieseritzky's set-up 3.Bc4, whose 3...Nc6 goes on in the Italian.
      const line = uciLine(...MEETING_LINE.slice(0, 5));
      const [nc6, ng5] = uciLine(...MEETING_LINE).slice(5);
      const lines = [{ uci: nc6, share: 1, cost: 0.3, answer: ng5 }];
      const at = keyAfter(...MEETING_LINE.slice(0, 5));
      mockSaved = { 'boden-kieseritzky': [{ ...SEED, line, lines, measured: true }] };
      const other = uciLine('e4', 'Nf6', 'Nf3', 'e5', 'Bc4');
      await mount(
        <Following
          start={other.slice(0, 4)}
          side="white"
          lessons={MEETING_LESSONS}
          opportunity={savedIn('boden-kieseritzky', at)}
        />,
        MEETING_INDEX,
      );
      await act(async () => shown().settings.onMode('practice'));
      const play = (uci: string) => act(async () => followed.at(-1)![1]({ type: 'move', uci }));
      await play(other[4]);
      await play(nc6);
      expect(shown().header.place).toMatchObject({ name: 'italian' });
      expect(shown().opportunities!.opened?.guide.key).toBe(at);
      const passes = () =>
        mockFetch.mock.calls.filter(
          ([endpoint, args]) =>
            endpoint === addMark && (args as { mark: string }).mark === 'passed',
        );
      expect(shown().headline.title).not.toBe('Line complete.');
      expect(passes()).toEqual([]);
      await play(ng5);
      expect(shown().headline.title).toBe('Line complete.');
      // Earned in the lesson the game is in, where the line ended.
      const key = keyAfter(...MEETING_LINE.slice(0, 7));
      expect(passes()).toContainEqual([addMark, { lesson: 'italian', key, mark: 'passed' }]);
    });

    it.each(['here once back in Explore', 'in another tab, mid-run'])(
      "keeps a run clean on an outdated save's old lines, its new measure done %s",
      async (where) => {
        const line = uciLine(...MEETING_LINE.slice(0, 5));
        const [nc6, ng5] = uciLine(...MEETING_LINE).slice(5);
        const lines = [{ uci: nc6, share: 1, cost: 0.3, answer: ng5 }];
        const save = { ...SEED, line, lines, measured: true };
        mockSaved = { 'boden-kieseritzky': [save] };
        const name = savedIn('boden-kieseritzky', keyAfter(...MEETING_LINE.slice(0, 5)));
        mockHome = () => ({ data: MEETING_LESSONS['boden-kieseritzky'], loading: false });
        await mount(
          <Following
            start={line.slice(0, 4)}
            side="white"
            lessons={MEETING_LESSONS}
            opportunity={name}
          />,
          MEETING_INDEX,
        );
        expect(mockUseMeasure).toHaveBeenLastCalledWith(expect.objectContaining({ line }));
        await act(async () => shown().settings.onMode('practice'));
        const play = (uci: string) => act(async () => followed.at(-1)![1]({ type: 'move', uci }));
        await play(line[4]);
        // The new measure's share of 3...Nc6 isn't the old one's.
        const here = where !== 'in another tab, mid-run';
        if (here) {
          // Whole as soon as it is asked for, so asking for it mid-run would show.
          const then = { end: { kind: 'won', score: 0.9 }, uci: ng5 } as const;
          const replies = [{ uci: nc6, share: 0.5, weight: 1, cost: 0.3, then }];
          const setup = { ...MEASURED, line: line.slice(4), lines: { replies } };
          mockUseMeasure.mockImplementation((ask) => (ask ? measureOf(setup) : mockUnmeasured));
        } else {
          const { trapped, gain } = MEASURED;
          const again = { trapped, gain, lines: [{ ...lines[0], share: 0.5 }] };
          mockSaved = {
            'boden-kieseritzky': [{ ...save, ...again, revision: MEASURE_REVISION }],
          };
        }
        await play(nc6);
        await play(ng5);
        const key = keyAfter(...MEETING_LINE.slice(0, 7));
        expect(mockFetch).toHaveBeenCalledWith(addMark, { lesson: 'italian', key, mark: 'passed' });
        const keeps = () => mockFetch.mock.calls.filter(([endpoint]) => endpoint === keepMeasure);
        expect(keeps()).toEqual([]);
        await act(async () => shown().settings.onMode('explore'));
        expect(openedAs('all').meters).toMatchObject({ share: MEASURED.trapped });
        const measured = expect.objectContaining({ revision: MEASURE_REVISION });
        const kept = [keepMeasure, { lesson: 'boden-kieseritzky', measured }];
        expect(keeps()).toEqual(here ? [kept] : []);
      },
    );

    it('keeps its guide where starting over leaves its lesson, and into another its line leads to', async () => {
      // Its set-up, 1.d4 d5, is before any lesson's own moves; it is saved under the Slav.
      const line = uciLine('d4', 'd5');
      const [c4, bf4] = [uci('d4', 'd5', 'c4'), uci('d4', 'd5', 'Bf4')];
      const lines: SavedSetup['lines'] = [
        { uci: c4, share: 0.5, cost: 0.3, answer: uci('d4', 'd5', 'c4', 'dxc4') },
        { uci: bf4, share: 0.5, best: true },
      ];
      mockSaved = { slav: [{ ...SEED, line, lines, measured: true }] };
      const at = keyAfter('d4', 'd5');
      await mount(<Following start={[...line, c4]} opportunity={savedIn('slav', at)} />);
      await act(async () => shown().settings.onMode('practice'));
      const replies = () => {
        expect(openedAs('branches').guide.key).toBe(at);
        return practicedUcis();
      };
      expect(shown().header.place).toMatchObject({ name: 'slav' });
      expect(replies()).toEqual([c4, bf4]);
      await act(async () => shown().header.onRestart!());
      expect(shown().header.place).toMatchObject({ name: 'Openings' });
      expect(shown().board.game.moves).toEqual(line);
      expect(replies()).toEqual([c4, bf4]);
      await act(async () => shown().settings.onMode('explore'));
      const { candidates, onPlay } = shown().moves!;
      await act(async () => onPlay(candidates.find(({ move }) => move.uci === bf4)!));
      expect(shown().header.place).toMatchObject({ name: 'anti-london' });
      // Saved already: its bookmark forgets it in the lesson that has it.
      const { guide, bookmark } = shown().opportunities!.opened!;
      expect([guide.key, bookmark!.tip]).toEqual([at, 'Remove from saved']);
      bookmark!.onPress!();
      expect(mockFetch).toHaveBeenLastCalledWith(unsaveSetup, { lesson: 'slav', key: at });
    });

    it.each([
      ['into the lesson a reply picks, and back at the start', ['d4', 'd5'], 'c4', 'c6'],
      ['where no lesson is picked', ['a3', 'e5'], 'b4', 'Bxb4'],
    ])('keeps the replies passed in a saved one %s', async (_, sans, mistake, best) => {
      const line = uciLine(...sans);
      const reply = uci(...sans, mistake);
      const answer = uci(...sans, mistake, best);
      const lines = [{ uci: reply, share: 1, cost: 0.3, answer }];
      mockSaved = { slav: [{ ...SEED, line, lines, measured: true }] };
      mockFetch.mockImplementation(async (endpoint, args) => {
        if (endpoint !== addMark) return;
        const { lesson, mark, key: at } = args as Parameters<typeof addMark>[0];
        mockProgress = withMark(mockProgress, lesson, mark, at);
      });
      await mount(<Following start={line} opportunity={savedIn('slav', keyAfter(...sans))} />);
      await act(async () => shown().settings.onMode('practice'));
      expect(passed()).toEqual([]);
      // A clean run plays all of it from where it starts.
      await act(async () => shown().header.onRestart!());
      for (const move of [...line, reply, answer].slice(shown().board.game.moves.length)) {
        await act(async () => followed.at(-1)![1]({ type: 'move', uci: move }));
      }
      // In the lesson the reply picked, if any, one step back, then started over at none.
      await act(async () => followed.at(-1)![1]({ type: 'goto', ply: line.length + 1 }));
      expect(passed()).toEqual(['passed']);
      await act(async () => shown().header.onRestart!());
      expect(shown().header.place).toMatchObject({ name: 'Openings' });
      expect(passed()).toEqual(['passed']);
    });

    describe('on moves several lessons share', () => {
      // 2.Nf3 is a choice of opening for Black without the guide: 2...Nf6, or 2...Nc6 of two lessons.
      const NF3 = ['e4', 'e5', 'Nf3'];
      const lessons = {
        stafford: guideLesson('stafford', 'black', [...NF3, 'Nf6', 'Nxe5', 'Nc6']),
        slav: guideLesson('slav', 'black', [...NF3, 'Nc6', 'd4', 'exd4']),
        'anti-london': guideLesson('anti-london', 'black', [...NF3, 'Nc6', 'Bb5', 'a6']),
        london: guideLesson('london', 'white', ['d4', 'd5', 'Bf4']),
      };
      const index = lessonIndex(Object.values(lessons)) as LessonIndex<LessonId>;
      const at = keyAfter('e4', 'e5');
      const [e4, e5, nf3] = uciLine(...NF3);
      const none: SetupRun = { line: [], setups: [], running: false };
      const show = (opportunity?: string) =>
        act(async () => {
          root ??= createRoot();
          root.render(
            <LessonIndexContext value={index}>
              <Following start={[e4]} opportunity={opportunity} lessons={lessons} />
            </LessonIndexContext>,
          );
        });
      const dispatched = (action: Parameters<GameStore[1]>[0]) =>
        act(async () => followed.at(-1)![1](action));
      const opened = () => shown().opportunities!.opened!;
      /** Opens the set-up 1.e4 e5, found or saved in the Stafford, whose one line goes on from 2.Nf3 with `sans`. */
      const openLine = async (from: 'found' | 'saved', ...sans: string[]) => {
        const [answer, reply, last] = uciLine(...NF3, ...sans).slice(3);
        const end = { kind: 'won', score: 0.9 } as const;
        const then: OurTurn = reply
          ? {
              uci: answer,
              cost: 0,
              then: { replies: [{ uci: reply, share: 1, weight: 1, then: { end, uci: last } }] },
            }
          : { end, uci: answer };
        mockSaved = {
          stafford: [
            {
              ...SEED,
              line: [e4, e5],
              lines: [{ uci: nf3, share: 1, cost: 0.3, answer }],
              measured: true,
            },
          ],
        };
        await openReplies([{ uci: nf3, share: 1, weight: 1, cost: 0.3, then }], from);
      };
      /** Opens the set-up 1.e4 e5, found with `replies` or as saved. */
      const openReplies = async (
        replies: readonly LineReply[],
        from: 'found' | 'saved' = 'found',
      ) => {
        const setup: Setup = {
          ...MEASURED,
          line: [e5],
          mistakes: replies.map(({ uci: mistake, share }) => ({ uci: mistake, share, cost: 0.3 })),
          lines: { replies },
        };
        const run: SetupRun = { line: [e4], setups: [setup], running: false };
        mockUseFinder.mockImplementation((ask) => (ask ? run : none));
        mockUseMeasure.mockReturnValue(measureOf(setup));
        mockHome = (id) => ({
          data: id ? lessons[id as keyof typeof lessons] : undefined,
          loading: false,
        });
        mockFetch.mockImplementation(async (endpoint, args) => {
          if (endpoint !== addMark) return;
          const { lesson, mark, key: marked } = args as Parameters<typeof addMark>[0];
          mockProgress = withMark(mockProgress, lesson, mark, marked);
        });
        await show();
        await act(async () => shown().opportunities!.finder.onFind());
        await show(from === 'saved' ? savedIn('stafford', at) : foundIn('openings-black', at));
      };
      afterEach(() => {
        mockUseFinder.mockImplementation(() => none);
        mockUseMeasure.mockReturnValue(mockUnmeasured);
        mockSettings.auto = false;
      });

      it.each([
        ['found', 'which picks a lesson', 'Nf6'],
        ['found', 'which two lessons share', 'Nc6'],
        ['found', 'of no lesson', 'd6'],
        // As after a reload, which opens a saved one before its lesson is picked.
        ['saved', 'which picks its lesson', 'Nf6'],
      ] as const)(
        'quizzes the answer of a %s one %s, and keeps it passed',
        async (from, _, best) => {
          await openLine(from, best);
          await act(async () => shown().settings.onMode('practice'));
          await act(async () => shown().header.onRestart!());
          expect(shown().board.game.moves).toEqual([e4, e5]);
          await dispatched({ type: 'move', uci: nf3 });
          expect(shown().moves?.candidates ?? []).toEqual([]);
          await dispatched({ type: 'move', uci: uci(...NF3, best) });
          await dispatched({ type: 'goto', ply: 3 });
          expect(passed()).toEqual(['passed']);
          await act(async () => shown().header.onRestart!());
          expect(passed()).toEqual(['passed']);
        },
      );

      it.each([
        [
          'counts no pass of the other side, whose learner played the replies',
          'white',
          undefined,
          'Nf3',
        ],
        ["counts the learner's side's pass", 'black', 'passed', 'd4'],
      ] as const)(
        '%s, in its marks and in the reply Practice plays first',
        async (_, side, mark, first) => {
          const reply = (share: number, ...sans: string[]) => {
            const [move, answer] = uciLine('e4', 'e5', ...sans).slice(2);
            const then = { end: { kind: 'won', score: 0.9 }, uci: answer } as const;
            return { uci: move, share, weight: share, cost: 0.3, then };
          };
          mockProgress = withMark({}, openingsId(side), 'passed', keyAfter(...NF3, 'd6'));
          mockProgress = withMark(mockProgress, 'london', 'passed', keyAfter(...NF3, 'd6'));
          await openReplies([reply(0.6, 'Nf3', 'd6'), reply(0.4, 'd4', 'exd4')]);
          mockSettings.auto = true;
          await act(async () => shown().settings.onMode('practice'));
          const { replies } = openedAs('branches');
          expect(replies.map(({ move }) => move.san)).toEqual(['Nf3', 'd4']);
          expect(replies.map((each) => each.mark)).toEqual([mark, undefined]);
          await act(async () => shown().header.onRestart!());
          await act(() => new Promise((done) => setTimeout(done, 600)));
          expect(shown().board.game.moves).toEqual([e4, e5, uci('e4', 'e5', first)]);
        },
      );

      it.each([
        ['while an opening is picked', NF3, 'Nf6'],
        ['in a lesson', [...NF3, 'Nc6', 'd4'], 'exd4'],
      ] as const)(
        "marks a row from any of its side's lessons, and none of the other side's, %s",
        async (_, sans, san) => {
          const row = async (lesson: string) => {
            mockProgress = withMark({}, lesson, 'seen', keyAfter(...sans, san));
            await show();
            await dispatched({ type: 'newGame', moves: uciLine(...sans) });
            return shown().moves!.marks.get(uci(...sans, san));
          };
          expect(await row('anti-london')).toBe('seen');
          expect(await row('london')).toBeUndefined();
        },
      );

      it.each([
        ['past a line end passed in another lesson of its side', 'slav', 'Nf3'],
        ['past no line end passed in a lesson of the other side', 'london', 'd4'],
      ] as const)('steers Practice %s', async (_, passedIn, next) => {
        const replies = (...sans: string[]) => ['e4', 'c6', ...sans, 'd5'];
        const caroKann = guideLesson('caro-kann', 'black', replies('d4'), replies('Nf3'));
        const own = { ...lessons, 'caro-kann': caroKann };
        mockSettings.auto = true;
        mockProgress = withMark({}, passedIn, 'passed', keyAfter(...replies('d4')));
        await mount(
          <Following start={uciLine('e4')} lessons={own} />,
          lessonIndex(Object.values(own)) as LessonIndex<LessonId>,
        );
        await act(async () => shown().settings.onMode('practice'));
        jest.useFakeTimers();
        await dispatched({ type: 'move', uci: uci('e4', 'c6') });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(600);
        });
        expect(shown().board.game.moves.at(-1)).toBe(uci('e4', 'c6', next));
      });

      it.each(['Nf6', 'Nc6'])('passes no answer Explore showed: 2...%s', async (best) => {
        await openLine('found', best);
        for (const move of uciLine(...NF3, best).slice(1))
          await dispatched({ type: 'move', uci: move });
        await act(async () => shown().settings.onMode('practice'));
        await act(async () => shown().header.onRestart!());
        expect(passed()).toEqual([]);
        // Played again, it does.
        await dispatched({ type: 'move', uci: nf3 });
        await dispatched({ type: 'move', uci: uci(...NF3, best) });
        await dispatched({ type: 'goto', ply: 3 });
        expect(passed()).toEqual(['passed']);
      });

      it('goes on with a run while its guide is saved in the lesson it got to', async () => {
        const line = uciLine(...NF3, 'Nf6', 'Nxe5', 'Nc6');
        await openLine('found', 'Nf6', 'Nxe5', 'Nc6');
        await act(async () => shown().settings.onMode('practice'));
        await act(async () => shown().header.onRestart!());
        for (const move of line.slice(2, 4)) await dispatched({ type: 'move', uci: move });
        await act(async () => opened().bookmark!.onPress!());
        const [, saved] = mockFetch.mock.calls.find(([endpoint]) => endpoint === saveSetup)!;
        const { lesson, setup } = saved as Parameters<typeof saveSetup>[0];
        expect(lesson).toBe('stafford');
        mockSaved = { stafford: [setup] };
        await show(savedIn('stafford', at));
        expect(opened().bookmark!.tip).toBe('Remove from saved');
        for (const move of line.slice(4)) await dispatched({ type: 'move', uci: move });
        await dispatched({ type: 'goto', ply: 3 });
        // 2.Nf3 in Practice, and 3.Nxe5 under it in Explore.
        expect(passed()).toEqual(['passed']);
        expect(openedAs('branches')).not.toHaveProperty('marks');
        await act(async () => shown().settings.onMode('explore'));
        expect([...openedAs('all').marks.values()]).toEqual(['passed', 'passed']);
      });
    });

    it.each([
      ['slav', 'anti-london'],
      ['anti-london', 'slav'],
    ])(
      'keeps to the save that is open where another lesson has one there: %s before %s',
      async (...order) => {
        const line = uciLine('d4', 'd5');
        const at = keyAfter('d4', 'd5');
        const [c4, bf4] = [uci('d4', 'd5', 'c4'), uci('d4', 'd5', 'Bf4')];
        const saves: SavedSetups = {
          slav: [
            { ...SEED, line, lines: [{ uci: c4, share: 1, cost: 0.3 }], measured: true, gain: 0.1 },
          ],
          // Not yet measured: opened in the Slav's place, it would close the Practice list.
          'anti-london': [{ ...SEED, line, lines: [{ uci: bf4, share: 1, cost: 0.3 }], gain: 0.2 }],
        };
        mockSaved = Object.fromEntries(order.map((lesson) => [lesson, saves[lesson]]));
        const show = (opportunity?: string) =>
          act(async () => {
            root ??= createRoot();
            root.render(
              <LessonIndexContext value={FIXTURE_INDEX}>
                <Following start={[...line, c4]} opportunity={opportunity} />
              </LessonIndexContext>,
            );
          });
        await show(savedIn('slav', at));
        await act(async () => shown().settings.onMode('practice'));
        await act(async () => shown().header.onRestart!());
        expect(shown().header.place).toMatchObject({ name: 'Openings' });
        // Only the Slav's save plays c4.
        expect(practicedUcis()).toEqual([c4]);
        // Back, then Forward.
        await show();
        await show(savedIn('slav', at));
        expect(practicedUcis()).toEqual([c4]);
        // A reply picks the lesson of the other save.
        await act(async () => followed.at(-1)![1]({ type: 'move', uci: bf4 }));
        expect(shown().header.place).toMatchObject({ name: 'anti-london' });
        expect(practicedUcis()).toEqual([c4]);
        shown().opportunities!.opened!.bookmark!.onPress!();
        expect(mockFetch).toHaveBeenLastCalledWith(unsaveSetup, { lesson: 'slav', key: at });
        // Forgotten, it closes: the other save doesn't take its place.
        const others = { 'anti-london': saves['anti-london'] };
        const lines = [{ uci: bf4, share: 1, cost: 0.3 }];
        for (const again of [true, false]) {
          mockSaved = others;
          await show(savedIn('slav', at));
          expect(shown().opportunities).toBeNull();
          // Another tab saves it again: the new save opens, not the one forgotten.
          mockSaved = { ...others, slav: [{ ...saves.slav[0], lines, measured: again }] };
          mockUseMeasure.mockClear();
          await show(savedIn('slav', at));
          if (again) expect(practicedUcis()).toEqual([bf4]);
          else expect(mockUseMeasure).toHaveBeenLastCalledWith(expect.objectContaining({ line }));
        }
        // Nor where another tab does while the game is in a lesson it doesn't lead to.
        mockSaved = { ...others, slav: [{ ...saves.slav[0], lines }] };
        await show(savedIn('slav', at));
        expect(practicedUcis()).toEqual([bf4]);
        const replay = (...moves: typeof line) =>
          act(async () => {
            followed.at(-1)![1]({ type: 'goto', ply: 0 });
            for (const move of moves) followed.at(-1)![1]({ type: 'move', uci: move });
          });
        await replay(...uciLine('e4', 'c6', 'd4', 'd5'));
        expect(shown().opportunities).toBeNull();
        mockSaved = { ...others, slav: [saves.slav[0]] };
        await replay(...line);
        expect(practicedUcis()).toEqual([c4]);
      },
    );

    it("keeps to the found set-up that is open in a lesson with its own guide there, and the lesson's to its row", async () => {
      const line = uciLine(...BC5);
      const at = keyAfter(...BC5);
      const start = line.slice(0, -1);
      const setup: Setup = {
        ...MEASURED,
        line: line.slice(-1),
        mistakes: [{ uci: uci(...BC5, 'h3'), share: 0.1, cost: 0.3 }],
        lines: undefined,
      };
      mockUseFinder.mockReturnValue({ line: start, setups: [setup], running: false });
      const index = lessonIndex([GUIDED]) as LessonIndex<LessonId>;
      const show = (opportunity: string, picked?: Lesson) =>
        act(async () => {
          root ??= createRoot();
          root.render(
            <LessonIndexContext value={index}>
              <Screen picked={picked} start={start} opportunity={opportunity} />
            </LessonIndexContext>,
          );
        });
      await show(foundIn('openings-black', at));
      const found = shown().opportunities!.opened!.guide;
      await show(foundIn('openings-black', at), GUIDED);
      expect(shown().opportunities!.opened).toMatchObject({
        guide: found,
        bookmark: { tip: 'Save' },
      });
      await show(at, GUIDED);
      const { guide, bookmark } = shown().opportunities!.opened!;
      expect(guide).not.toEqual(found);
      expect(bookmark).toBeUndefined();
      mockUseFinder.mockReturnValue({ line: [], setups: [], running: false });
    });

    it('opens the found set-up its row lists, not a save of another lesson there', async () => {
      const start = NXF7.slice(0, 5);
      mockSaved = { slav: [{ ...SEED, gain: 0.1, measured: true }] };
      mockUseFinder.mockReturnValue({ line: start, setups: [MEASURED], running: false });
      await mount(<Screen start={start} opportunity={foundIn('openings-black', key)} />);
      expect(shown().opportunities!.opened).toMatchObject({
        meters: { gain: MEASURED.gain },
        bookmark: undefined,
      });
      mockUseFinder.mockReturnValue({ line: [], setups: [], running: false });
    });

    it.each([true, false])(
      'keeps to the found set-up that is open where a reply picks a lesson with a save there: measured %s',
      async (measured) => {
        const [d4, d5] = uciLine('d4', 'd5');
        const at = keyAfter('d4', 'd5');
        const [c4, bf4] = [uci('d4', 'd5', 'c4'), uci('d4', 'd5', 'Bf4')];
        const then = {
          end: { kind: 'won', score: 0.9 },
          uci: uci('d4', 'd5', 'c4', 'dxc4'),
        } as const;
        const replies = [{ uci: c4, share: 0.1, weight: 1, cost: 0.3, then }];
        const setup: Setup = {
          ...MEASURED,
          line: [d5],
          mistakes: [{ uci: c4, share: 0.1, cost: 0.3 }],
          lines: { replies },
        };
        const run: SetupRun = { line: [d4], setups: [setup], running: false };
        const none: SetupRun = { line: [], setups: [], running: false };
        mockUseFinder.mockImplementation((ask) => (ask ? run : none));
        mockUseMeasure.mockReturnValue(measureOf(setup));
        const lines = [{ uci: bf4, share: 1, cost: 0.3 }];
        mockSaved = { slav: [{ ...SEED, line: [d4, d5], lines, measured, gain: 0.2 }] };
        const show = (opportunity?: string) =>
          act(async () => {
            root ??= createRoot();
            root.render(
              <LessonIndexContext value={FIXTURE_INDEX}>
                <Following start={[d4]} opportunity={opportunity} />
              </LessonIndexContext>,
            );
          });
        await show();
        await act(async () => shown().opportunities!.finder.onFind());
        await show(foundIn('openings-black', at));
        await act(async () => shown().settings.onMode('practice'));
        await act(async () => shown().header.onRestart!());
        expect(shown().board.game.moves).toEqual([d4, d5]);
        const asked = mockUseMeasure.mock.lastCall![0];
        const opened = () => openedAs('branches');
        // The save already there plays bf4.
        expect(practicedUcis()).toEqual([c4]);
        await act(async () => followed.at(-1)![1]({ type: 'move', uci: c4 }));
        expect(shown().header.place).toMatchObject({ name: 'slav' });
        expect(practicedUcis()).toEqual([c4]);
        expect(mockUseMeasure).toHaveBeenLastCalledWith(asked);
        // Saved, it is the Slav's from then on, in place of the one there.
        expect(opened().bookmark!.tip).toBe('Save');
        await act(async () => opened().bookmark!.onPress!());
        const [, saved] = mockFetch.mock.calls.find(([endpoint]) => endpoint === saveSetup)!;
        expect(saved).toMatchObject({ lesson: 'slav', setup: { gain: MEASURED.gain } });
        const name = savedIn('slav', at);
        expect(mockRename).toHaveBeenLastCalledWith(name);
        mockSaved = { slav: [{ ...SEED, line: [d4, d5], lines, measured, gain: MEASURED.gain }] };
        await show(name);
        expect(opened().bookmark!.tip).toBe('Remove from saved');
        await act(async () => shown().settings.onMode('explore'));
        expect(openedAs('all').meters.gain).toBe(MEASURED.gain);
        mockUseFinder.mockImplementation(() => none);
        mockUseMeasure.mockReturnValue(mockUnmeasured);
      },
    );

    it.each([
      ['whose lines trap nothing', { walked: { lines: MEASURED.lines! } }, ['Nxf7']],
      ['whose likely replies are no mistakes after all', {}, []],
    ])(
      'keeps the guide of one %s open in Practice, its measure kept',
      async (_, found, replies) => {
        mockUseMeasure.mockReturnValue({ ...found, whole: true, running: false });
        await open(SEED);
        expect(openedAs('all').meters).toEqual({ reach: 0.4, share: 0, gain: 0 });
        expect(mockFetch).toHaveBeenCalledWith(
          keepMeasure,
          expect.objectContaining({ measured: expect.objectContaining({ measured: true }) }),
        );
        await act(async () => shown().settings.onMode('practice'));
        expect(practiced().map(({ san }) => san)).toEqual(replies);
        expect(openedAs('branches').noTrap).toBe(true);
        mockUseMeasure.mockReturnValue(mockUnmeasured);
      },
    );

    it('goes on measuring in Practice, which shows its guide only once measured', async () => {
      await open(SEED);
      await act(async () => shown().settings.onMode('practice'));
      expect(mockUseMeasure).toHaveBeenLastCalledWith(
        expect.objectContaining({ line: SEED.line, source: SEED.source }),
      );
      expect(shown().opportunities).toBeNull();
    });
  });

  it('practices inside an open guide: its branches alone, and starting over keeps it open', async () => {
    const setup = keyAfter(...BC5);
    await mount(<Screen picked={GUIDED} start={uciLine(...START)} opportunity={setup} />);
    openedAs('all');
    await act(async () => shown().settings.onMode('practice'));
    expect(practiced().map(({ san }) => san)).toEqual(['Be2', 'h3', 'Bg5', 'Be3']);
    // Not its name, its idea or what answers a reply, which give the trap away.
    const { guide, replies } = openedAs('branches');
    expect(Object.keys(guide)).toEqual(['key', 'entering']);
    for (const reply of replies)
      expect(Object.keys(reply)).toEqual(['id', 'move', 'share', 'ofGames', 'mark']);
    await act(async () => shown().header.onRestart!());
    const picked = uciLine(...BC5).slice(
      0,
      pickingMoves(guidePath(FIXTURE_INDEX, 'black', uciLine(...BC5))),
    );
    expect(picked.length).toBeGreaterThan(0);
    expect(shown().board.game.moves).toEqual(picked);
    expect(openedAs('branches').guide.key).toBe(setup);
  });

  it("opens a cue's guide from its card, which the opened guide's tree replaces", async () => {
    const setup = keyAfter(...BC5);
    const cue = uciLine(...BC5, 'Bg5');
    const showCue = (opportunity?: string) =>
      act(async () => {
        root ??= createRoot();
        root.render(
          <LessonIndexContext value={FIXTURE_INDEX}>
            <Screen picked={GUIDED} start={cue} opportunity={opportunity} />
          </LessonIndexContext>,
        );
      });
    await showCue();
    const card = shown().cue!;
    expect(card.guide!.guide.key).toBe(setup);
    card.guide!.onOpen();
    expect(mockPush).toHaveBeenLastCalledWith(
      opportunityHref(setup, cue, cue.length, 'black', 'stafford'),
    );
    await showCue(setup);
    expect(shown().opportunities!.opened).toBeDefined();
    expect(shown().cue?.guide).toBeUndefined();
  });

  it('opens no guide where the set-up stores no lines', async () => {
    await mount(
      <Screen
        picked={CARO_KANN}
        start={uciLine('e4', 'c6', 'd4')}
        opportunity={keyAfter('e4', 'c6')}
      />,
    );
    expect(shown().opportunities!.opened).toBeUndefined();
  });

  it("reads lichess's games in the opponent's band once the learner signed in", async () => {
    mockSignedIn = true;
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4');
    expect(shown().opportunities!.finder.source).toEqual({ from: 'lichess', band: 1400 });
  });
  it("asks lichess's shares only where a listed row lacks one, and lists what it has", async () => {
    const live = { shares: { g1f3: 0.5 }, source: { from: 'lichess', band: 1400 } } as const;
    mockLichessShares.mockReturnValue(live);
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4');
    const line = uciLine('e4', 'c6', 'd4');
    const moves = shown().moves!;
    // Every row the guide lists here has its count: nothing to ask, but the list still takes what's known.
    expect(mockLichessShares).toHaveBeenLastCalledWith(line, 1400, false);
    expect(moves.live).toBe(live);
  });

  it("names who replies past a line the review's Explore opened, which nobody else played", async () => {
    const played = { moves: uciLine('e4', 'c6', 'd4') };
    await mount(<Screen picked={CARO_KANN} start={played.moves.slice()} played={played} />);
    expect(shown().board.rival).toMatchObject({
      name: 'White',
      detail: expect.stringMatching(/^The guide's moves, then /),
    });
  });

  it('names the players of a game played elsewhere, and keeps them in its review, shared link and a guide opened over it', async () => {
    const played = {
      moves: uciLine('e4', 'c6', 'd4'),
      players: { white: 'Lance5500', black: 'TryingHard87' },
      ratings: { white: 1612, black: 1580 },
      from: 'https://lichess.org/q7ZvsdUF',
      result: '1-0',
    } as const;
    // Whoever is played against is none of them, and their rating isn't shown as one's.
    playAgainst(profileOf(game('white', 'd4', 'd5')));
    mockTrained = { games: 60, version: TRAINING_VERSION };
    await mount(<Screen picked={CARO_KANN} start={played.moves.slice()} played={played} />);
    expect(shown().strengthRated).toBe(false);
    const { board, review, share, link } = shown();
    expect([board.rival.name, board.player?.name]).toEqual(['Lance5500', 'TryingHard87']);
    expect(board.rival.detail).toBe('White');
    expect(review.button.href).toEqual(
      reviewHref(played.moves, 'black', 'caro-kann', { ...played, mode: 'explore' }),
    );
    expect(review.button.resigns).toBeUndefined();
    expect(share.href).toEqual(positionHref(played.moves, 3, 'black', 'caro-kann', played));
    expect(link).toEqual({ url: 'https://lichess.org/q7ZvsdUF', site: 'lichess' });
    // A guide opened over it keeps the game's players, ratings, page and result.
    shown().opportunities!.onGuide('setup');
    const { params } = mockPush.mock.lastCall![0] as ReturnType<typeof opportunityHref>;
    expect(readOrigin(params)).toEqual({
      players: played.players,
      ratings: played.ratings,
      from: played.from,
      result: played.result,
    });
  });
  it("calls an imported game's unnamed rival the opponent, not the guide", async () => {
    const played = addressPlayed({ moves: 'e2e4 c7c6 d2d4', result: '1-0' })!;
    await mount(<Screen picked={CARO_KANN} start={played.moves.slice()} played={played} />);
    expect(shown().board.rival).toMatchObject({ name: 'Opponent', detail: 'White' });
  });

  it("names the rival's moves as likely replies, with whose they are", async () => {
    await showAfter(CARO_KANN, 'e4', 'c6');
    expect(shown().moves).toMatchObject({ heading: 'likely replies', owner: 'White' });
  });

  it("lists the guide's moves as the review's list does there", async () => {
    const line = uciLine('e4', 'c6', 'd4', 'd5');
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4', 'd5');
    const moves = shown().moves!;
    const lesson = CARO_KANN;
    const { opponent } = mockSettings;
    const {
      leadsTo,
      leadsAlways: _always,
      played: _,
      ...list
    } = guideList({
      lesson,
      index: FIXTURE_INDEX,
      view: lessonView({ lesson, line, ply: line.length, opponent }),
      learner: 'black',
      opponent,
      picking: false,
      switches: mockSettings,
      progress: UNTOUCHED,
      verdicts: new Map(),
      steps: moves.steps,
      stepRows: moves.stepRows,
      book: moves.book,
      person: undefined,
    })!;
    expect(list.candidates.length).toBeGreaterThan(1);
    expect(moves).toMatchObject(list);
    expect(moves.candidates.map(moves.leadsTo)).toEqual(list.candidates.map(leadsTo));
  });

  it('takes the headline from the status and links its eyebrow to every opening', async () => {
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4');
    const { headline, header } = shown();
    expect(headline).toMatchObject({ eyebrow: 'Caro-Kann Defence', title: 'Your move.' });
    expect(headline).not.toHaveProperty('pastGuide');
    expect(headline.failure).toBeUndefined();
    expect(headline.eyebrowLink).toBe(header.placeLink);
  });

  it("shows a pick's wait on its row, leaving the headline as it was", async () => {
    await showWaiting('e2e4', undefined);
    expect(shown().moves?.loadingMove).toBe('e2e4');
    expect(shown().headline.title).toBe('Pick an opening.');
  });

  it("shows a pick's wait in the headline when no row is listed for it", async () => {
    await showWaiting('h2h4', undefined);
    expect(shown().moves?.loadingMove).toBeUndefined();
    expect(shown().headline.title).toBe('Setting the stage…');
  });

  it('passes on how much of the headline a narrow page draws', async () => {
    await showAfter(CARO_KANN, 'e4', 'c6', 'd4');
    // No "your move" line once the learner has moved, and the guide still leads.
    expect(shown().status).toStrictEqual({ news: 'none', pastGuide: undefined });
  });
});
