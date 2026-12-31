// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act, type MouseEventHandler, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import type { PhonePage } from '@/components/PhonePages';
import type { Analysis, FinalAnalysis } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import type { GuideList } from '@/lesson/guideList';
import type { Lesson, LessonMove } from '@/lesson/lesson';
import { guideAlone } from '@/lesson/guides';
import { keyAfter, SAMPLE, uciLine, withMoves } from '@/lesson/lesson.fixture';
import { startsWith } from '@/lesson/openings';
import { FIXTURE_INDEX } from '@/lesson/openings.fixture';
import type { Candidate } from '@/lesson/select';
import { LessonIndexContext } from '@/resources/lesson';
import type { Searches } from '@/review/line';
import { listing, partial } from '@/review/review.fixture';
import { type ReviewScreen, startReview } from '@/review/screen';
import { shownReview } from '@/review/shown';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { PhoneReview } from './PhoneReview';
import { PlayOn } from './PlayOn';
import { ReviewActionBar } from './ReviewActions';
import { ReviewPanel } from './ReviewPanel';
import { type ReviewView, sideNames } from './reviewView';

// The graph draws with react-native-svg, and its gestures need gesture handler's root.
jest.mock('./ReviewGraph', () => ({ ReviewGraph: () => <span data-testid="graph" /> }));
// Its font needs Expo's asset registry too.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
// A link draws its text, names where it goes, and hands a click to its press.
jest.mock('expo-router', () => ({
  Link: ({
    children,
    href,
    onPress,
  }: {
    children: ReactNode;
    href: unknown;
    onPress?: MouseEventHandler;
  }) => (
    <span data-href={JSON.stringify(href)} onClick={onPress}>
      {children}
    </span>
  ),
}));
const mockPush = jest.fn();
jest.mock('@/components/navigation', () => ({
  ...jest.requireActual<object>('@/components/navigation'),
  usePushUnlessNavigating: () => mockPush,
}));

const mockPlayAgainst = jest.fn();
jest.mock('@/components/opponent/usePlayAgainst', () => ({
  usePlayAgainst: () => mockPlayAgainst,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 1.e4 e5 2.Qh5, the learner playing Black.
const LINE = ['e2e4', 'e7e5', 'd1h5'];
const SEARCHED: readonly FinalAnalysis[] = [
  listing(['e2e4', 0.55], ['d2d4', 0.55]),
  listing(['e7e5', 0.55], ['c7c5', 0.56], ['e7e6', 0.57]),
  listing(['g1f3', 0.55], ['b1c3', 0.53]),
  listing(['b8c6', 0.4]),
];

/** How a review is shown: whose moves are the learner's, and the page's state of retries and side lines. */
interface Shown {
  readonly learner?: Color;
  readonly screen?: Partial<ReviewScreen>;
  /** Stockfish's analyses of positions off the game, by the moves to them. */
  readonly offGame?: Readonly<Record<string, Analysis>>;
  /** The plies whose search gave up. */
  readonly failed?: readonly number[];
  /** The lesson the learner played it in. */
  readonly lesson?: Lesson;
  /** Whether the game was played in Practice: it was, unless said. */
  readonly practice?: boolean;
}

const words = (line: readonly string[]) => line.join(' ');

/** The review of LINE with the analyses of `searched` plies, at `ply`. */
function review(
  ply: number,
  searched: readonly number[],
  overrides: Partial<ReviewView> = {},
  {
    learner = 'black',
    screen = {},
    offGame = {},
    failed = [],
    lesson,
    practice = true,
  }: Shown = {},
): ReviewView {
  const at: ReviewScreen = { ...startReview('', ply), ...screen, ply };
  const isAt = (line: readonly string[], plies: readonly number[]) =>
    plies.includes(line.length) && startsWith(LINE, line);
  const searches: Searches = {
    analysis: (line) => (isAt(line, searched) ? SEARCHED[line.length] : offGame[words(line)]),
    error: (line) => (isAt(line, failed) ? new Error('gave up') : undefined),
  };
  return {
    ...shownReview({
      moves: LINE,
      learner,
      practice,
      guides: lesson && guideAlone(lesson, LINE),
      studied: () => true,
      screen: at,
      searches,
    }).view,
    goto: () => {},
    point: () => {},
    retry: () => {},
    showAnswer: () => {},
    toSide: () => {},
    instead: () => {},
    showRare: () => {},
    searchTriesAgain: () => {},
    tryAgain: () => {},
    ...overrides,
  };
}

/** Renders the panel (or `ui`), and reads its host with `read`. */
function render<T>(
  view: ReviewView,
  read: (host: HTMLElement) => T,
  ui = <ReviewPanel eyebrow="Review" learner="black" names={sideNames('black')} review={view} />,
) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <SettingsProvider>{ui}</SettingsProvider>
      </SilkProvider>,
    ),
  );
  const result = read(host);
  act(() => root.unmount());
  host.remove();
  return result;
}

/** What screen readers hear: the text outside `aria-hidden` parts. */
function spoken(host: HTMLElement) {
  const copy = host.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? '';
}

const heading = (host: HTMLElement) => host.querySelector('[role="heading"]')?.textContent;
const button = (host: HTMLElement, name: RegExp) =>
  [...host.querySelectorAll<HTMLElement>('[role="button"]')].find((element) =>
    name.test(element.getAttribute('aria-label') ?? element.textContent ?? ''),
  );

describe('ReviewPanel', () => {
  it('says the reviews are coming in, with how far they have got, while moves wait', () => {
    render(review(0, [0, 1]), (host) => {
      expect(heading(host)).toBe('The reviews are coming in…');
      expect(host.textContent).toContain('Checking each move: 2 of 3.');
      // The scoresheet rings the move still waiting.
      expect(button(host, /^Qh5, not judged yet$/)).toBeDefined();
    });
  });

  it("names a judged move's label, and lists Stockfish's other moves beside it, each labelled", () => {
    render(review(3, [0, 1, 2, 3]), (host) => {
      expect(heading(host)).toBe('Mistake.');
      expect(host.textContent).toContain('2.Qh5');
      expect(button(host, /^Nf3, Best move: /)).toBeDefined();
      expect(button(host, /^Nc3, Good move: .* Here: 2%\./)).toBeDefined();
    });
  });

  it("shows the side line's move judged, and its strip goes along it or back to the game", () => {
    // Off 2.Qh5, the learner's own 2.Nf3 Nc6 3.Bc4: 2.Nf3 judged best, the rest still waiting.
    const lines = new Map([[2, ['g1f3', 'b8c6', 'f1c4']]]);
    const offGame = {
      'e2e4 e7e5 g1f3 b8c6': partial(12, ['f1b5', 0.55]),
      'e2e4 e7e5 g1f3 b8c6 f1c4': partial(12, ['g8f6', 0.53]),
    };
    const onLine = { screen: { lines, board: { side: 1 } }, offGame };
    const toSide = jest.fn<(at: number) => void>();
    const goto = jest.fn();
    render(review(2, [0, 1, 2], { toSide, goto }, onLine), (host) => {
      expect(heading(host)).toBe('Best move.');
      expect(host.textContent).toContain('Your line: 2.Nf3.');
      // Stockfish's other move from the same position.
      expect(button(host, /^Nc3/)).toBeDefined();
      // A waiting move its sketch labels shows that label, as on the graph.
      expect(button(host, /^3\.Bc4$/)!.querySelector('[aria-label="Good move"]')).not.toBeNull();
      // One it doesn't yet is ringed, as on the scoresheet.
      act(() => button(host, /^Nc6, not judged yet$/)!.click());
      expect(toSide).toHaveBeenCalledWith(2);
      act(() => button(host, /^Return to the game/)!.click());
      expect(goto).toHaveBeenCalledWith(2);
    });
    // Back at the position it left, the game's move shows, and the line waits to go back onto.
    render(review(2, [0, 1, 2], {}, { screen: { lines }, offGame }), (host) => {
      expect(host.textContent).not.toContain('Your line:');
      expect(button(host, /^2\.Nf3/)?.getAttribute('aria-selected')).not.toBe('true');
      expect(button(host, /^Return to the game/)).toBeUndefined();
    });
  });

  it("previews a row on the board when pointed at, and plays Stockfish's in place of the move", () => {
    const point = jest.fn();
    const instead = jest.fn();
    render(review(3, [0, 1, 2, 3], { point, instead }), (host) => {
      act(() => button(host, /^Qh5/)!.click());
      expect(point).toHaveBeenCalledWith('d1h5');
      act(() => button(host, /^Nf3/)!.focus());
      expect(point).toHaveBeenLastCalledWith('g1f3');
      act(() => button(host, /^Nf3/)!.click());
      expect(instead).toHaveBeenCalledWith('g1f3');
    });
  });

  it('offers Try again on a move whose search gave up, and searches it again', () => {
    const tryAgain = jest.fn();
    render(review(3, [0, 1, 2], { tryAgain }, { failed: [3] }), (host) => {
      expect(heading(host)).toBe('No verdict yet.');
      act(() => button(host, /Try again/)!.click());
      expect(tryAgain).toHaveBeenCalled();
    });
  });

  it('goes to the next moment, and keeps Retry and Show best disabled', () => {
    const goto = jest.fn();
    const accuracy = { white: undefined, black: undefined };
    render(review(0, [0, 1, 2, 3], { nextMoment: 2, goto, accuracy }), (host) => {
      expect(heading(host)).toBe('The reviews are in.');
      act(() => button(host, /First moment/)!.click());
      expect(goto).toHaveBeenCalledWith(2);
      expect(button(host, /^Retry/)?.getAttribute('aria-disabled')).toBe('true');
      expect(button(host, /^Show best/)?.getAttribute('aria-disabled')).toBe('true');
    });
  });

  it("gives the verdict on the learner's accuracy at the start, over the game and its moments", () => {
    const checked = (black: ReviewView['accuracy']['black']) =>
      review(0, [0, 1, 2, 3], { accuracy: { white: 64, black }, moments: [2] });
    render(checked(81), (host) => {
      expect(heading(host)).toBe('Warm applause.');
      expect(host.textContent).toContain('2 moves. 1 moment to replay.');
    });
    render(checked('brief'), (host) => {
      expect(heading(host)).toBe('A brief appearance.');
      // The reason is the title's tooltip, which screen readers hear after it.
      expect(host.textContent).toContain(
        'A brief appearance.No verdict or accuracy: fewer than 8 of your moves were judged',
      );
      // Once: the narrow page's short line, which screen readers skip, doesn't repeat it.
      expect(spoken(host).match(/No verdict or accuracy/g)).toHaveLength(1);
    });
  });

  it("tallies each side's labels at the start, the learner's first, and none at a move", () => {
    /** Each label's row: its counts, the learner's then the opponent's. */
    const counts = (host: HTMLElement) =>
      [...host.querySelectorAll('[role="table"] [role="row"]')]
        .slice(1)
        .map((row) => row.textContent?.slice(-2));
    // 1.e4 and 1...e5 are each side's best move; 2.Qh5 is White's mistake.
    render(review(0, [0, 1, 2, 3]), (host) => {
      expect(counts(host)).toEqual(['00', '00', '11', '00', '00', '00', '00', '01', '00']);
    });
    render(review(2, [0, 1, 2, 3]), (host) => expect(counts(host)).toEqual([]));
  });

  it("lists an opportunity's moves only where the game played one", () => {
    const labels = (host: HTMLElement) =>
      [...host.querySelectorAll('[role="table"] [role="img"]')].map((badge) =>
        badge.getAttribute('aria-label'),
      );
    render(review(0, [0, 1, 2, 3]), (host) =>
      expect(labels(host)).not.toContain('Opportunity move'),
    );
    const played = { white: {}, black: { opportunity: 1 } };
    render(review(0, [0, 1, 2, 3], { tally: played }), (host) =>
      expect(labels(host)).toContain('Opportunity move'),
    );
  });

  /** The panel of White's review, at 2.Qh5, a mistake. */
  const asWhite = (view: ReviewView) => (
    <ReviewPanel eyebrow="Review" learner="white" names={sideNames('white')} review={view} />
  );

  it('disables Next moment once no moment is left to visit', () => {
    const nextDisabled = (ply: number) => {
      const view = review(ply, [0, 1, 2, 3], {}, { learner: 'white' });
      return render(
        view,
        (host) => button(host, /Next moment/)!.getAttribute('aria-disabled') === 'true',
        asWhite(view),
      );
    };
    expect(nextDisabled(2)).toBe(false);
    // 2.Qh5 is the only moment, and the review opened at it.
    expect(nextDisabled(3)).toBe(true);
  });

  it("hides Stockfish's moves at the learner's mistake, and offers Retry and Show best", () => {
    const retry = jest.fn();
    const showAnswer = jest.fn();
    const view = review(3, [0, 1, 2, 3], { retry, showAnswer }, { learner: 'white' });
    render(
      view,
      (host) => {
        expect(heading(host)).toBe('Mistake.');
        expect(host.textContent).toContain('Find a better move than 2.Qh5.');
        expect(host.textContent).toContain('Other moves hidden');
        expect(button(host, /^Nf3/)).toBeUndefined();
        act(() => button(host, /^Retry/)!.click());
        expect(retry).toHaveBeenCalled();
        act(() => button(host, /^Show best/)!.click());
        expect(showAnswer).toHaveBeenCalled();
      },
      asWhite(view),
    );
  });

  it("shows Stockfish's moves at once at a mistake in a game not played in Practice, with no Retry or Show best", () => {
    const view = review(3, [0, 1, 2, 3], {}, { learner: 'white', practice: false });
    render(
      view,
      (host) => {
        expect(heading(host)).toBe('Mistake.');
        expect(host.textContent).not.toContain('Find a better move');
        expect(host.textContent).not.toContain('Other moves hidden');
        expect(button(host, /^Nf3/)).toBeDefined();
        expect(button(host, /^Retry/)).toBeUndefined();
        expect(button(host, /^Show best/)).toBeUndefined();
      },
      asWhite(view),
    );
  });

  /** A lesson for Black whose guide answers 1.e4 with `move`, so 1...e5 leaves it. */
  const playing = (move: LessonMove) => withMoves(SAMPLE, keyAfter('e4'), () => [move]);

  it("asks for the guide's move, or one stronger than the game's, where a fine move left the guide", () => {
    const lesson = playing({ uci: 'c7c5', book: true });
    render(review(2, [0, 1, 2, 3], {}, { lesson }), (host) => {
      expect(host.textContent).toContain("Find the guide's move, or one stronger than 1…e5.");
      expect(host.textContent).toContain('Other moves hidden');
    });
  });

  it("names an opportunity's move as the opportunity's, not the guide's", () => {
    const lesson = playing({ uci: 'c7c5', book: true, found: true });
    render(review(2, [0, 1, 2, 3], {}, { lesson }), (host) => {
      expect(host.textContent).toContain("Find an opportunity's move, or one stronger than 1…e5.");
      expect(host.textContent).not.toContain("the guide's");
    });
    const screen = { shown: new Set([2]), board: 'answer' } as const;
    render(review(2, [0, 1, 2, 3], {}, { lesson, screen }), (host) => {
      expect(heading(host)).toBe('Opportunity move.');
      expect(host.textContent).toContain("An opportunity's move: 1…c5.");
      expect(host.textContent).toContain("c5 is an opportunity's move.");
      expect(host.textContent).toContain("Show best: an opportunity's move here");
      expect(host.textContent).not.toMatch(/the guide's move/i);
    });
  });

  it("names a try that passes, and shows Stockfish's moves with Show best disabled", () => {
    const tries = new Map([[3, ['g1f3']]]);
    const view = review(3, [0, 1, 2, 3], {}, { learner: 'white', screen: { tries, board: 'try' } });
    render(
      view,
      (host) => {
        expect(heading(host)).toBe('Best move.');
        expect(host.textContent).toContain('Found with 2.Nf3, on try 1.');
        expect(host.textContent).not.toContain('Other moves hidden');
        expect(button(host, /^Nc3/)).toBeDefined();
        expect(button(host, /^Show best/)?.getAttribute('aria-disabled')).toBe('true');
      },
      asWhite(view),
    );
  });

  describe('Play on from here', () => {
    const link = (host: HTMLElement) =>
      [...host.querySelectorAll<HTMLElement>('[data-href]')].find((element) =>
        element.textContent?.includes('Play on from here'),
      );
    const goesTo = (host: HTMLElement) => JSON.parse(link(host)!.getAttribute('data-href')!);
    beforeEach(() => {
      mockPush.mockClear();
      mockPlayAgainst.mockClear();
    });

    it('goes on from the move the board shows, on every move, over the review', () => {
      const names = sideNames('white');
      for (const [ply, moves] of [
        [1, 'e2e4'],
        [2, 'e2e4 e7e5'],
        // The learner's mistake, not the move that corrects it, and with that still hidden.
        [3, 'e2e4 e7e5 d1h5'],
      ] as const) {
        const view = review(ply, [0, 1, 2, 3], {}, { learner: 'white' });
        const to = { pathname: '/play', params: { moves, side: 'white' } };
        render(
          view,
          (host) => {
            expect(goesTo(host)).toEqual(to);
            // A plain click pushes it over the review, through the push a double click cannot repeat.
            act(() => link(host)!.click());
            expect(mockPush).toHaveBeenLastCalledWith(to);
          },
          <ReviewPanel
            eyebrow="Review"
            learner="white"
            names={names}
            review={view}
            playOn={<PlayOn review={view} learner="white" />}
          />,
        );
      }
      // Nobody in particular was played, so who plays stays as chosen.
      expect(mockPlayAgainst).not.toHaveBeenCalled();
    });

    it("goes on in a lesson's game where its moves have picked one, and else where the opponent replies", () => {
      const view = review(1, []);
      const free = (moves: string) => ({ pathname: '/play', params: { moves, side: 'black' } });
      const inLesson = (id: string, moves: string) => ({
        pathname: `/lesson/${id}`,
        params: { moves },
      });
      for (const [lesson, sans, to] of [
        // The Slav and the anti-London share these.
        ['slav', ['d4', 'd5'], free('d2d4 d7d5')],
        ['slav', ['d4', 'd5', 'c4'], inLesson('slav', 'd2d4 d7d5 c2c4')],
        ['slav', ['d4', 'd5', 'Bf4'], inLesson('anti-london', 'd2d4 d7d5 c1f4')],
        // A free game stays one.
        [undefined, ['d4', 'd5', 'c4'], free('d2d4 d7d5 c2c4')],
      ] as const) {
        render(
          view,
          (host) => expect(goesTo(host)).toEqual(to),
          <LessonIndexContext value={FIXTURE_INDEX}>
            <PlayOn review={{ playOnFrom: uciLine(...sans) }} learner="black" lesson={lesson} />
          </LessonIndexContext>,
        );
      }
    });

    it('is against the person an imported game was played with', () => {
      const view = review(2, [0, 1, 2, 3], {}, { learner: 'white' });
      const anna = { id: { site: 'lichess', name: 'Anna' }, rating: 1437 } as const;
      render(
        view,
        (host) => {
          act(() => link(host)!.click());
          expect(mockPlayAgainst).toHaveBeenCalledWith(anna);
          expect(mockPush).toHaveBeenCalledTimes(1);
        },
        <PlayOn review={view} learner="white" opponent={anna} />,
      );
    });
  });

  it('checks a try Stockfish did not list, then keeps the moves hidden when it fails', () => {
    const tries = new Map([[3, ['a2a3']]]);
    const screen = { tries, board: 'try' } as const;
    const waiting = review(3, [0, 1, 2, 3], {}, { learner: 'white', screen });
    render(waiting, (host) => expect(heading(host)).toBe('Checking your try…'), asWhite(waiting));
    const failed = review(
      3,
      [0, 1, 2, 3],
      {},
      { learner: 'white', screen, offGame: { 'e2e4 e7e5 a2a3': listing(['e7e5', 0.3]) } },
    );
    render(
      failed,
      (host) => {
        expect(heading(host)).toBe('Blunder.');
        expect(host.textContent).toContain('Your retry: 2.a3.');
        expect(host.textContent).toContain('Other moves hidden');
      },
      asWhite(failed),
    );
  });

  it("shows the opponent's move with its comparison, and nothing to retry", () => {
    render(review(3, [0, 1, 2, 3]), (host) => {
      expect(host.textContent).not.toContain('Other moves hidden');
      expect(button(host, /^Retry/)?.getAttribute('aria-disabled')).toBe('true');
    });
  });
});

describe('ReviewPanel against the guide', () => {
  type Theory = NonNullable<ReviewView['theory']>;
  const candidate = (uci: string, san: string, book?: true) =>
    ({ move: { uci, book }, san, from: uci.slice(0, 2), to: uci.slice(2), next: san }) as Candidate;
  /** The guide's list where it was played: built as `guideList` builds it, for the lesson's list. */
  const listOf = (owner: string | undefined, ...candidates: Candidate[]): GuideList => ({
    heading: owner ? 'likely replies' : 'Your candidates',
    owner,
    position: 'here',
    home: 'The guide',
    played: undefined,
    candidates,
    rare: [],
    engineBest: undefined,
    main: candidates[0],
    book: new Map(),
    verdicts: undefined,
    opportunities: new Set(),
    steps: undefined,
    stepRows: [],
    facingRows: [],
    facing: new Map(),
    trapsBy: undefined,
    person: undefined,
    shareTip: undefined,
    theirs: undefined,
    marks: new Map(),
    leadsTo: () => undefined,
    leadsAlways: () => false,
  });
  /** The guide plays 2.Nf3 or 2.Nc3 after 1.e4 e5, so 2.Qh5 leaves it. */
  const LEFT_AT_QH5: Theory = { departure: { kind: 'left', ply: 2 }, step: 'left' };
  const shownList = (list: GuideList) => ({ list, live: undefined, rareShown: false });
  const AT_QH5 = {
    theory: LEFT_AT_QH5,
    guideList: shownList(listOf('White', candidate('g1f3', 'Nf3', true), candidate('b1c3', 'Nc3'))),
  };

  it("lists the lesson's list beside the move, and marks the move that left it", () => {
    render(review(3, [0, 1, 2, 3], AT_QH5), (host) => {
      expect(host.textContent).toContain("White's likely replies");
      expect(button(host, /^Nf3, Book/)).toBeDefined();
      expect(button(host, /^Nc3/)).toBeDefined();
      expect(button(host, /^Qh5, .*Left the guide here\./)).toBeDefined();
    });
  });

  it("lists the opportunities' moves with what they do, past the guide too", () => {
    const guideList = shownList({
      ...listOf('White'),
      main: undefined,
      steps: new Map([['g1f3', { kind: 'enters', to: 'set-up' }]]),
      stepRows: [candidate('g1f3', 'Nf3')],
    });
    render(review(3, [0, 1, 2, 3], { guideList }), (host) => {
      expect(button(host, /^Nf3, .*Sets the trap/)).toBeDefined();
    });
  });

  it('marks the guide move played', () => {
    const list = { ...listOf(undefined, candidate('e7e5', 'e5')), played: 'e7e5' };
    render(review(2, [0, 1, 2, 3], { guideList: shownList(list) }), (host) => {
      expect(button(host, /^e5, Played in the game/)).toBeDefined();
    });
  });

  it("lists the guide's moves on a side line's move, marked as the line's", () => {
    const list = {
      ...listOf(undefined, candidate('e7e5', 'e5'), candidate('c7c5', 'c5')),
      played: 'c7c5',
    };
    const onLine = { screen: { lines: new Map([[1, ['c7c5']]]), board: { side: 1 } } };
    const instead = jest.fn();
    const view = { instead, guideList: shownList(list) };
    render(review(1, [0, 1, 2, 3], view, onLine), (host) => {
      expect(button(host, /^c5, Played in your line/)).toBeDefined();
      act(() => button(host, /^e5/)!.click());
      expect(instead).toHaveBeenCalledWith('e7e5');
    });
    render(review(1, [0, 1, 2, 3], { ...view, hidden: 'until found' }, onLine), (host) => {
      expect(host.textContent).not.toContain('Your candidates');
    });
  });

  it('lists a rare move played with the common rows, the rarer ones still hidden', () => {
    const rare = (uci: string, san: string) => ({ ...candidate(uci, san), rare: true });
    const list = {
      ...listOf('White', candidate('g1f3', 'Nf3', true), rare('d1h5', 'Qh5')),
      played: 'd1h5',
      rare: [rare('a2a3', 'a3'), rare('h2h3', 'h3')],
    };
    const showRare = jest.fn();
    const guideList = shownList(list);
    render(review(3, [0, 1, 2, 3], { guideList, showRare }), (host) => {
      expect(button(host, /^Qh5, Played in the game/)).toBeDefined();
      act(() => button(host, /^Show 2 rarer replies$/)!.click());
      expect(showRare).toHaveBeenCalledWith(true);
    });
    render(review(3, [0, 1, 2, 3], { guideList: { ...guideList, rareShown: true } }), (host) => {
      expect(button(host, /^a3/)).toBeDefined();
    });
  });

  it("hides the guide's list with Stockfish's moves at the learner's mistake", () => {
    const view = review(3, [0, 1, 2, 3], AT_QH5, { learner: 'white' });
    render(
      view,
      (host) => {
        expect(host.textContent).toContain('Other moves hidden');
        expect(host.textContent).not.toContain('likely replies');
      },
      <ReviewPanel eyebrow="Review" learner="white" names={sideNames('white')} review={view} />,
    );
  });

  it('says at the start who left the guide, and goes to that move', () => {
    const goto = jest.fn();
    const theory: Theory = { ...LEFT_AT_QH5, step: undefined };
    render(review(0, [0, 1, 2, 3], { theory, goto }), (host) => {
      act(() => button(host, /^Opponent left the guide with 2\.Qh5\.$/)!.click());
      expect(goto).toHaveBeenCalledWith(3);
    });
  });

  it('names where the game left the guide at a move past it, and goes there', () => {
    const goto = jest.fn();
    const theory: Theory = { departure: { kind: 'left', ply: 1 }, step: 'out' };
    render(review(3, [0, 1, 2, 3], { theory, goto }), (host) => {
      act(() => button(host, /^You left the guide with 1\.\.\.e5\.$/)!.click());
      expect(goto).toHaveBeenCalledWith(2);
    });
  });
});

describe('PhoneReview', () => {
  it('shows the page it is given, keeping the other mounted and hidden', () => {
    const view = review(2, [0, 1, 2, 3]);
    const shown = (page: PhonePage<'review'>) =>
      render(
        view,
        (host) => {
          const scoresheet = host.querySelector('[role="region"][aria-label="Scoresheet"]')!;
          // One of Stockfish's other moves in the move card.
          const card = button(host, /^c5/)!;
          const graph = host.querySelector('[data-testid="graph"]')!;
          return {
            scoresheet: scoresheet.closest('[inert]') !== null,
            card: card.closest('[inert]') !== null,
            // Above the pages, so it never slides away.
            graph: graph.closest('[inert]') !== null,
          };
        },
        <PhoneReview
          names={sideNames('black')}
          eyebrow="Review"
          learner="black"
          review={view}
          page={page}
          onPage={() => {}}
        />,
      );
    expect(shown('review')).toEqual({ scoresheet: true, card: false, graph: false });
    expect(shown('scoresheet')).toEqual({ scoresheet: false, card: true, graph: false });
  });
});

describe('ReviewActionBar', () => {
  it('opens the board by Explore, its icon alone beside Retry, disabled with nowhere to go', () => {
    const explore = '/lesson/caro-kann?moves=e2e4';
    for (const practice of [true, false]) {
      const view = review(1, [0, 1, 2, 3], {}, { practice });
      mockPush.mockClear();
      render(
        view,
        (host) => {
          expect(button(host, /^Explore$/)!.textContent).toBe(practice ? '' : ' Explore');
          act(() => button(host, /^Explore$/)!.click());
          expect(mockPush).toHaveBeenCalledWith(explore);
        },
        <ReviewActionBar {...view} explore={explore} />,
      );
      render(
        view,
        (host) => expect(button(host, /^Explore$/)!.getAttribute('aria-disabled')).toBe('true'),
        <ReviewActionBar {...view} />,
      );
    }
  });

  it('names its other actions, and goes to the next moment', () => {
    const goto = jest.fn();
    const view = review(1, [0, 1, 2, 3], { nextMoment: 2, goto });
    render(
      view,
      (host) => {
        expect(host.querySelector('[role="toolbar"]')?.getAttribute('aria-label')).toBe(
          'Review actions',
        );
        expect(button(host, /^Retry/)?.getAttribute('aria-disabled')).toBe('true');
        expect(button(host, /^Show best/)?.getAttribute('aria-disabled')).toBe('true');
        // Beside Retry and Show best, it fits its share of the bar in one word.
        expect(button(host, /^Next moment$/)?.textContent).not.toContain('Next moment');
        act(() => button(host, /^Next moment$/)!.click());
        expect(goto).toHaveBeenCalledWith(2);
      },
      <ReviewActionBar {...view} />,
    );
  });

  it('has no Retry or Show best, and names Next moment whole, in a game not played in Practice', () => {
    const view = review(1, [0, 1, 2, 3], { nextMoment: 2 }, { practice: false });
    render(
      view,
      (host) => {
        expect(button(host, /^Retry/)).toBeUndefined();
        expect(button(host, /^Show best/)).toBeUndefined();
        expect(button(host, /^Next moment$/)?.textContent).toContain('Next moment');
      },
      <ReviewActionBar {...view} />,
    );
  });
});
