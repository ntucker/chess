// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { DataProvider, getDefaultManagers, useController } from '@data-client/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { accountsText, parseAccounts } from '@/accounts/accounts';
import { InFront } from '@/context/inFront';
import { remakeableKey, storageKey } from '@/context/storage';
import type { Lesson } from '@/lesson/lesson';
import { readShippedLesson, readShippedShared, uciLine } from '@/lesson/lesson.fixture';
import { type LessonIndex, lessonIndex, lessonOf } from '@/lesson/openings';
import {
  FIXTURE_INDEX,
  FIXTURE_LESSONS,
  MEETING_INDEX,
  MEETING_LESSONS,
} from '@/lesson/openings.fixture';
import { sharedGuides } from '@/lesson/shared';
import { type Judgement, repeatedMoves } from '@/profile/lookOut';
import { parseProfile, type ProfileGame, profileText } from '@/profile/profile';
import { game, profileOf } from '@/profile/profile.fixture';
import {
  LESSON_INDEX,
  type LessonId,
  LESSONS,
  LessonIndexContext,
  SHARED,
} from '@/resources/lesson';
import { Profile, ProfilesSync } from '@/resources/profiles';
import { AnalysisManager } from '@/resources/analysis';
import { signOutLichess } from '@/resources/accounts';
import { keepJudgements } from '@/resources/judgements';
import { reviewHref } from '@/review/address';
import { ProfileLoader } from '@/components/opponent/ProfileLoader';
import { SETTINGS_KEY } from '@/settings/settings';
import { SettingsProvider, useSettingsDispatch } from '@/settings/SettingsProvider';
import * as engine from '@/stockfish/engine.fixture';
import { themes } from '@/theme/theme';

import { LookOut } from './LookOutPage';

// Its font loads through Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
jest.mock('@/stockfish/engine', () => jest.requireActual('@/stockfish/engine.fixture'));
jest.mock('@/maia/engine', () => ({ maiaEvaluation: jest.fn() }));
jest.mock('@/patricia/engine', () => ({}));
jest.mock('@/engine/demand', () => ({ useNeedsStockfish: () => {} }));
const mockPush = jest.fn();
jest.mock('@/components/navigation', () => ({ usePushUnlessNavigating: () => mockPush }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const times = (count: number, played: ProfileGame) => Array.from({ length: count }, () => played);

/** Three times the Slav, which a lesson teaches, and three times 2...f6, which the lesson 1.e4 picks doesn't. */
const GAMES = [
  ...times(3, game('black', 'd4', 'd5', 'c4', 'c6')),
  ...times(3, game('black', 'e4', 'e5', 'Nf3', 'f6')),
];
const NO_LESSONS = lessonIndex([]) as LessonIndex<LessonId>;
/** A game in which they walk into the Stafford's queen trap with 6.Bg5. */
const TRAPPED = game(
  'white',
  ...['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5', 'Bg5'],
);
const FINE: Judgement = { before: 0.5, loss: 0, best: 'e7e5' };
/** What Stockfish made of each move of `GAMES`, by the move alone: `open` keeps it for every position the move is played in. */
const JUDGED: Record<string, Judgement> = {
  [uciLine('d4', 'd5')[1]]: FINE,
  [uciLine('e4', 'e5')[1]]: FINE,
  c7c6: { before: 0.5, loss: 0.1, best: 'e7e6' },
  f7f6: { before: 0.45, loss: 0.15, best: 'b8c6' },
};

/** What other parts of the app do while the page is open: sign out, and bring in a third game of the Stafford, a rated one. */
function Elsewhere() {
  const ctrl = useController();
  const bring = () => {
    const games = [{ ...TRAPPED, rating: 1900 }, ...times(2, TRAPPED)];
    const profile = { ...profileOf(...games), complete: true, checked: Date.now() };
    void ctrl.set(Profile, profile, profile);
  };
  return (
    <>
      <button onClick={() => void ctrl.fetch(signOutLichess)}>Sign out</button>
      <button onClick={bring}>Bring a game</button>
    </>
  );
}

/** Judges the first move of games that start 1.a3 a6, as Stockfish would. */
function FindFine() {
  const ctrl = useController();
  const [{ id }] = repeatedMoves(times(3, game('black', 'a3', 'a6')));
  return (
    <button onClick={() => void ctrl.fetch(keepJudgements, { [id]: FINE })}>
      Find 1...a6 fine
    </button>
  );
}

function StopPractising() {
  const dispatch = useSettingsDispatch();
  const id = { site: 'lichess', name: 'Ned' } as const;
  return (
    <button onClick={() => dispatch({ type: 'personRemoved', id })}>
      Stop practising against Ned
    </button>
  );
}

/** The page, and ways to leave it and open it again, and to put another screen in front of it and take that away. */
function Visits({ name }: { readonly name?: string }) {
  const [visit, setVisit] = useState(0);
  const [inFront, setInFront] = useState(true);
  return (
    <>
      <button onClick={() => setVisit(visit + 1)}>Open the page again</button>
      <button onClick={() => setInFront(!inFront)}>Another screen in front</button>
      <InFront value={inFront}>
        <LookOut key={visit} name={name} />
      </InFront>
    </>
  );
}

const NED = { username: 'Ned', token: 'secret' };

let root: Root | undefined;
let host: HTMLElement;
const realFetch = globalThis.fetch;
beforeEach(() => {
  jest.useFakeTimers();
  // React reports each name a site doesn't find.
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  engine.searched.length = 0;
  mockPush.mockClear();
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '' }) as Response;
  for (const id of ['slav', 'caro-kann'] as const) {
    jest.spyOn(LESSONS, id).mockResolvedValue({ default: FIXTURE_LESSONS[id] as Lesson });
  }
  jest.spyOn(SHARED, 'black').mockResolvedValue({
    default: sharedGuides(Object.values(FIXTURE_LESSONS), 'black'),
  });
  jest.spyOn(SHARED, 'white').mockResolvedValue({
    default: sharedGuides(Object.values(MEETING_LESSONS), 'white'),
  });
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  host.remove();
  globalThis.fetch = realFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Opens the page for Ned, signed in with lichess, whose games and `judged` moves (in that order) the device keeps, or for `name`; signed in as `accounts` says. */
async function open(
  judged: Record<string, Judgement>,
  games = GAMES,
  index = FIXTURE_INDEX,
  name?: string,
  accounts: Parameters<typeof accountsText>[0] = { lichess: NED },
  complete = true,
) {
  localStorage.setItem(storageKey('accounts'), accountsText(accounts));
  localStorage.setItem('profile/lichess/ned', profileText({ ...profileOf(...games), complete }));
  const kept = Object.entries(judged).flatMap(([move, judgement]) =>
    repeatedMoves(games).flatMap(({ id, uci }) => (uci === move ? [[id, judgement] as const] : [])),
  );
  localStorage.setItem(remakeableKey('judgements'), JSON.stringify(Object.fromEntries(kept)));
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <DataProvider
        managers={() => [new AnalysisManager(), new ProfilesSync(), ...getDefaultManagers()]}
      >
        <LessonIndexContext value={index}>
          <SilkProvider theme={themes.dark}>
            <SettingsProvider>
              <ProfileLoader />
              <Elsewhere />
              <StopPractising />
              <FindFine />
              <Visits name={name} />
            </SettingsProvider>
          </SilkProvider>
        </LessonIndexContext>
      </DataProvider>,
    ),
  );
  await act(async () => jest.advanceTimersByTimeAsync(1000));
}
const button = (name: RegExp) => buttons(name).at(0);
const buttons = (name: RegExp) =>
  [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"]')].filter(
    (control) => name.test(control.getAttribute('aria-label') ?? control.textContent!),
  );

it('shows the moves they repeat that cost them, but none a lesson teaches', async () => {
  await open(JUDGED);
  expect(host.textContent).toContain('2...f6');
  expect(host.textContent).toContain('3 of your 3 games');
  expect(host.textContent).toContain('Winning chances 45% → 30%');
  expect(host.textContent).not.toContain('2...c6');
  expect(host.textContent).not.toContain('left to check');
  await act(async () => button(/^Practice a better move than 2...f6/)!.click());
  // Its review, which judges each try at a better move.
  expect(mockPush).toHaveBeenCalledWith(
    reviewHref(uciLine('e4', 'e5', 'Nf3', 'f6'), 'black', 'caro-kann', {
      ply: 4,
      mode: 'practice',
    }),
  );
});

it('leaves out a move any guide teaches there, before one is picked and after another order', async () => {
  jest.spyOn(LESSONS, 'italian').mockResolvedValue({ default: MEETING_LESSONS.italian as Lesson });
  const games = [
    ...times(3, game('white', 'e4', 'e5', 'Nf3')),
    ...times(3, game('white', 'e4', 'e5', 'f3')),
    ...times(3, game('white', 'e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Nf6', 'Ng5')),
  ];
  const costly: Judgement = { before: 0.55, loss: 0.1, best: 'd2d4' };
  const taught = { g1f3: costly, f3g5: costly, f2f3: costly };
  await open({ e2e4: FINE, f1c4: FINE, ...taught }, games, MEETING_INDEX);
  expect(host.textContent).not.toContain('left to check');
  expect(host.textContent).toContain('2.f3');
  for (const taughtMove of ['2.Nf3', '4.Ng5']) expect(host.textContent).not.toContain(taughtMove);
  // Theirs, though Stockfish likes another.
  expect(host.textContent).toContain('Play Nf3 instead');
  await act(async () => button(/^Practice a better move than 2.f3/)!.click());
  // Against a guide that has 2.Nf3, which 2.f3 leads to none of.
  expect(mockPush).toHaveBeenCalledWith(
    reviewHref(uciLine('e4', 'e5', 'f3'), 'white', 'boden-kieseritzky', {
      ply: 3,
      mode: 'practice',
    }),
  );
});

it('finds the lesson only some of their orders of moves lead to, whichever came last', async () => {
  jest.spyOn(LESSONS, 'stafford').mockResolvedValue({ default: readShippedLesson('stafford') });
  jest.spyOn(SHARED, 'black').mockResolvedValue({ default: readShippedShared('black') });
  // The Stafford Gambit after 5.d3, where it plays 5...Bc5; from 1.d3 the game is in no guide.
  const stafford = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3'];
  const other = ['d3', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'e4'];
  expect(lessonOf(LESSON_INDEX, 'black', uciLine(...other))).toBeUndefined();
  const costly: Judgement = { before: 0.4, loss: 0.1, best: 'f8e7' };
  const orders = [
    times(3, game('black', ...stafford, 'Bc5')),
    times(3, game('black', ...other, 'Ng8')),
  ];
  for (const games of [orders.flat(), orders.toReversed().flat()]) {
    await open({ f8c5: costly, f6g8: costly }, games, LESSON_INDEX);
    expect(host.textContent).toContain('5...Ng8');
    expect(host.textContent).toContain('Play Bc5 instead');
    expect(host.textContent).not.toContain('5...Bc5');
    await act(async () => root!.unmount());
  }
});

/** The lists' headings, in the page's order. */
const headings = () =>
  Array.from(host.querySelectorAll('[role="heading"]'), ({ textContent }) => textContent);
const COSTLY = 'Moves you keep playing that cost you';

it('puts the moves that cost them last, where Stockfish adds to them below everything else', async () => {
  await open({ f7f6: JUDGED.f7f6 });
  expect(headings().at(-1)).toBe(COSTLY);
  // Six games say nothing of how they score.
  expect(host.textContent).toContain(
    'No opening yet that you played in 10 or more games between rated players.',
  );
});

it('looks for a name typed on Import, unless it is one of theirs', async () => {
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'ned');
  expect(host.textContent).toContain('2...f6');
  await act(async () => root!.unmount());
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'Olga');
  expect(host.querySelector('input')!.value).toBe('Olga');
  expect(host.textContent).not.toContain('2...f6');
});

it('searches the moves not judged yet, one at a time', async () => {
  const { f7f6, c7c6 } = JUDGED;
  await open({ f7f6, c7c6 });
  expect(host.textContent).toContain('2 moves left to check');
  expect(engine.searched).toEqual(['d2d4']);
});

it('adds each costly move after those found before it', async () => {
  const { f7f6, c7c6 } = JUDGED;
  // No lessons, so none teaches 2...c6, which comes first in the games.
  await open({ f7f6, c7c6 }, GAMES, NO_LESSONS);
  expect(host.textContent).toMatch(/2\.\.\.f6.*2\.\.\.c6.*2 moves left to check/);
});

/** A game of Ned's as Black, as lichess gives it. */
const played = (moves: string) => (day: number) =>
  `[Event "Rated"]\n[White "Anna"]\n[Black "Ned"]\n[UTCDate "2026.12.0${day}"]\n[UTCTime "10:00:00"]\n[TimeControl "180+2"]\n\n${moves} *\n\n`;

/** Has lichess keep the page waiting for games, until what this returns gives them. */
function lichessWaits() {
  let answer = (_: string) => {};
  const games = new Promise<string>((resolve) => (answer = resolve));
  globalThis.fetch = async () =>
    ({ ok: true, status: 200, text: () => games }) as unknown as Response;
  return answer;
}

it('lists the costliest first of what was found while their games still loaded', async () => {
  const answer = lichessWaits();
  await open(JUDGED, GAMES, NO_LESSONS, undefined, { lichess: NED }, false);
  expect(host.textContent).not.toContain('2...f6');
  // 2...c6 costs them less than 2...f6 until these are here.
  answer([4, 5, 6].map(played('1. d4 d5 2. c4 c6')).join(''));
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).toMatch(/2\.\.\.c6.*2\.\.\.f6/);
});

it('leaves the cards where they are while a move of newer games is checked', async () => {
  const answer = lichessWaits();
  const { f7f6, c7c6, ...fine } = JUDGED;
  await open({ ...fine, c7c6, f7f6 }, GAMES, NO_LESSONS);
  expect(host.textContent).toMatch(/2\.\.\.f6.*2\.\.\.c6/);
  expect(host.textContent).not.toContain('left to check');
  // 2...c6 now costs them more over all their games, and 1...a6 is new.
  answer(
    [...[1, 2, 3].map(played('1. a3 a6')), ...[4, 5, 6].map(played('1. d4 d5 2. c4 c6'))].join(''),
  );
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).toMatch(/2\.\.\.f6.*2\.\.\.c6.*1 move left to check/);
  // Nor do they move once nothing is left to check.
  await act(async () => button(/^Find 1...a6 fine$/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).not.toContain('left to check');
  expect(host.textContent).toMatch(/2\.\.\.f6.*2\.\.\.c6/);
});

it('shows the costliest once they were all found before, ten at a time', async () => {
  const first = ['a3', 'a4', 'b3', 'b4', 'c3', 'c4', 'd3', 'd4', 'e3', 'e4', 'f3', 'f4'];
  const games = first.flatMap((move, n) => times(3 + n, game('black', move, 'a6')));
  await open({ a7a6: JUDGED.c7c6 }, games, NO_LESSONS);
  const cards = () => host.querySelectorAll('[aria-label^="Practice a better move"]').length;
  expect(host.textContent).toContain('14 of your 14 games');
  expect(host.textContent).not.toContain('4 of your 4 games');
  expect(cards()).toBe(10);
  await act(async () => button(/^Show 2 more$/)!.click());
  expect(cards()).toBe(12);
  expect(button(/^Show .* more$/)).toBeUndefined();
});

it('says nothing of their moves, openings or traps until every game asked for is here', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => '' }) as Response;
  await open({}, times(2, GAMES[0]), FIXTURE_INDEX, undefined, { lichess: NED }, false);
  expect(host.textContent!.match(/Once your games are here/g)).toHaveLength(3);
  expect(host.textContent).not.toContain('No move yet');
});

it('leaves out a move whose lesson fails to load, says so, and tries again', async () => {
  jest.spyOn(LESSONS, 'caro-kann').mockRejectedValueOnce(new Error('offline'));
  await open(JUDGED);
  expect(host.textContent).not.toContain('2...f6');
  expect(host.textContent).toContain('Some of your moves could not be checked.');
  // Under the traps', since the fixture's other lessons have no file.
  await act(async () =>
    buttons(/Try again/)
      .at(-1)!
      .click(),
  );
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).toContain('2...f6');
  expect(host.textContent).not.toContain('could not be checked');
});

/** A game of someone named Olga. */
const OLGA =
  '[Event "Rated"]\n[UTCDate "2026.12.01"]\n[UTCTime "10:00:00"]\n[White "Olga"]\n[Black "Anna"]\n[TimeControl "180+2"]\n\n1. e4 e5 *\n\n';
/** Whose games the device keeps. */
const keptOf = () => Object.keys(localStorage).filter((key) => key.startsWith('profile/'));
const chips = () =>
  Array.from(host.querySelectorAll('[role="radio"]'), ({ textContent }) => textContent);

/** Opens the page for a name typed on Import, Olga's, and picks it on lichess, beside Ned's. */
async function openTyped() {
  globalThis.fetch = async (address) => {
    const { host: site, pathname } = new URL(String(address));
    const found = site === 'lichess.org' && /olga$/i.test(pathname);
    return { ok: found, status: found ? 200 : 404, text: async () => OLGA } as Response;
  };
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'Olga');
  await act(async () => button(/^Look at the games of Olga from lichess/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
}

it('keeps a name typed beside the others, until they take it away', async () => {
  await openTyped();
  expect(chips()).toEqual(['Olga', 'Ned']);
  await act(async () => button(/^Ned, lichess$/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).toContain('2...f6');
  expect(chips()).toEqual(['Olga', 'Ned']);
  expect(keptOf()).toEqual(['profile/lichess/ned', 'profile/lichess/olga']);
  await act(async () => button(/^Olga, lichess$/)!.click());
  await act(async () => button(/^Remove Olga/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(chips()).toEqual(['Ned']);
  expect(keptOf()).toEqual(['profile/lichess/ned']);
});

it("shows a name's games again long after they looked at another", async () => {
  await openTyped();
  expect(host.textContent).toContain('1 game');
  await act(async () => button(/^Ned, lichess$/)!.click());
  // Longer than the store keeps what nothing shows.
  await act(async () => jest.advanceTimersByTimeAsync(11 * 60_000));
  await act(async () => button(/^Remove Ned/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(button(/^Remove Olga/)).toBeDefined();
  expect(host.textContent).toContain('1 game');
});

it('keeps their account away while they look at another name and take that away too', async () => {
  await openTyped();
  for (const name of [/^Ned, lichess$/, /^Remove Ned/, /^Olga, lichess$/, /^Remove Olga/]) {
    await act(async () => button(name)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
  }
  expect(host.textContent).not.toContain('2...f6');
  expect(button(/^Remove/)).toBeUndefined();
});

/** chess.com with Olga's games, and lichess without her. */
const olgaOnChesscom: typeof fetch = async (address) => {
  const { host: site, pathname } = new URL(String(address));
  if (site !== 'api.chess.com') return { ok: false, status: 404, text: async () => '' } as Response;
  const archive = 'https://api.chess.com/pub/player/olga/games/2026/12';
  const body = pathname.endsWith('/archives')
    ? { archives: [archive] }
    : { games: [{ rules: 'chess', pgn: OLGA }] };
  const text = JSON.stringify(body);
  return { ok: true, status: 200, text: async () => text, json: async () => body } as Response;
};

it('takes away a chess.com name for good, though it is also their account there', async () => {
  globalThis.fetch = olgaOnChesscom;
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'Olga');
  await act(async () => button(/^Look at the games of Olga from chess.com/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  // Kept as their account alone, the one Import clears, and shown.
  expect(chips()).toEqual(['Ned', 'Olga']);
  expect(parseAccounts(localStorage.getItem(storageKey('accounts'))!).chesscom).toEqual({
    username: 'Olga',
  });
  expect(localStorage.getItem(SETTINGS_KEY) ?? '').not.toContain('Olga');
  await act(async () => button(/^Remove Olga/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(chips()).toEqual(['Ned']);
  expect(keptOf()).toEqual(['profile/lichess/ned']);
});

it('shows the chess.com name they pick though another tab just kept another as their account', async () => {
  globalThis.fetch = olgaOnChesscom;
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'Olga');
  const other = { lichess: NED, chesscom: { username: 'Ada' } };
  localStorage.setItem(storageKey('accounts'), accountsText(other));
  await act(async () => button(/^Look at the games of Olga from chess.com/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(button(/^Remove Olga/)).toBeDefined();
  expect(chips()).toContain('Olga');
  expect(parseAccounts(localStorage.getItem(storageKey('accounts'))!)).toEqual(other);
});

it('keeps a chess.com name once, however another tab spelled it', async () => {
  globalThis.fetch = olgaOnChesscom;
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'Olga');
  const other = { lichess: NED, chesscom: { username: 'olga' } };
  localStorage.setItem(storageKey('accounts'), accountsText(other));
  await act(async () => button(/^Look at the games of Olga from chess.com/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(chips()).toEqual(['Ned', 'olga']);
  expect(localStorage.getItem(SETTINGS_KEY) ?? '').not.toMatch(/olga/i);
});

it('keeps a chess.com name once, though another tab just put it in the place of the one shown', async () => {
  globalThis.fetch = olgaOnChesscom;
  const ada = { lichess: NED, chesscom: { username: 'Ada' } };
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'Olga', ada);
  expect(chips()).toEqual(['Ned', 'Ada']);
  const other = { lichess: NED, chesscom: { username: 'Olga' } };
  localStorage.setItem(storageKey('accounts'), accountsText(other));
  await act(async () => button(/^Look at the games of Olga from chess.com/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(chips()).toEqual(['Ned', 'Olga']);
  expect(localStorage.getItem(SETTINGS_KEY) ?? '').not.toContain('Olga');
});

it('takes away the chess.com name shown, not another that another tab just saved', async () => {
  globalThis.fetch = olgaOnChesscom;
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'Olga');
  await act(async () => button(/^Look at the games of Olga from chess.com/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  const other = { lichess: NED, chesscom: { username: 'Ada' } };
  localStorage.setItem(storageKey('accounts'), accountsText(other));
  await act(async () => button(/^Remove Olga/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(chips()).toEqual(['Ned', 'Ada']);
  expect(parseAccounts(localStorage.getItem(storageKey('accounts'))!)).toEqual(other);
  expect(keptOf()).toEqual(['profile/lichess/ned']);
});

it("takes an account's games off the device when they sign out", async () => {
  await open(JUDGED);
  expect(keptOf()).toEqual(['profile/lichess/ned']);
  await act(async () => button(/^Sign out/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(keptOf()).toEqual([]);
});

it('leaves the games of someone they also practise against, until that is over too', async () => {
  const people = [{ site: 'lichess', name: 'Ned', level: 1500 }];
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ people }));
  await open(JUDGED);
  await act(async () => button(/^Remove Ned/)!.click());
  await act(async () => button(/^Sign out/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).not.toContain('2...f6');
  expect(keptOf()).toEqual(['profile/lichess/ned']);
  await act(async () => button(/^Stop practising/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(keptOf()).toEqual([]);
});

it('leaves the games of an account of someone they also practise against', async () => {
  const kim = { site: 'chess.com', name: 'Kim', also: [{ site: 'lichess', name: 'Ned' }] };
  const people = [{ ...kim, level: 1500, speed: 'rapid' }];
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ people, profile: kim }));
  // Only their rapid games count when they are played; here all of them do.
  await open(
    JUDGED,
    GAMES.map((one, n) => (n % 3 ? one : { ...one, speed: 'rapid' })),
  );
  expect(host.textContent).toContain('2...f6');
  expect(button(/^Load older games/)).toBeDefined();
  expect(button(/account|^Time format/)).toBeUndefined();
  await act(async () => button(/^Remove Ned/)!.click());
  await act(async () => button(/^Sign out/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).not.toContain('2...f6');
  expect(keptOf().sort()).toEqual(['profile/chess.com/kim', 'profile/lichess/ned']);
});

it.each([
  ['a second', 1000],
  // Longer than the store keeps what nothing shows.
  ['11 minutes', 11 * 60_000],
])("asks for their account's games again when the page opens %s later", async (_, wait) => {
  await open(JUDGED);
  await act(async () => button(/^Remove Ned/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(wait));
  expect(keptOf()).toEqual([]);
  await act(async () => button(/^Open the page again/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(button(/^Remove Ned/)).toBeDefined();
  expect(keptOf()).toEqual(['profile/lichess/ned']);
});

it.each([
  ['at once', 100],
  ['later', 5000],
])(
  'loads their games again when asked %s, after another tab removed them while a page was on its way',
  async (_, wait) => {
    const answer = lichessWaits();
    await open(JUDGED, GAMES, FIXTURE_INDEX, undefined, { lichess: NED }, false);
    const older = () => button(/^Load older games$/)!;
    expect(older().getAttribute('aria-disabled')).toBe('true');
    const key = 'profile/lichess/ned';
    localStorage.removeItem(key);
    await act(async () =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: null })),
    );
    answer(played('1. a3 a6')(1));
    await act(async () => jest.advanceTimersByTimeAsync(wait));
    expect(keptOf()).toEqual([]);
    expect(host.textContent).toContain('2...f6');
    const again = lichessWaits();
    await act(async () => older().click());
    expect(host.querySelector('[aria-label^="Loading Ned\'s games"]')).not.toBeNull();
    again([1, 2].map(played('1. a3 a6')).join(''));
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(parseProfile(localStorage.getItem(key) ?? '')?.games).toHaveLength(2);
    expect(host.textContent).not.toContain('2...f6');
    expect(host.querySelector('[aria-label^="Loading Ned\'s games"]')).toBeNull();
  },
);

it.each([
  ['at once', 100],
  ['later', 5000],
])(
  'loads their games when the page opens again %s after a page came for games removed here',
  async (_, wait) => {
    const answer = lichessWaits();
    await open(JUDGED, GAMES, FIXTURE_INDEX, undefined, { lichess: NED }, false);
    await act(async () => button(/^Remove Ned/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    answer(played('1. a3 a6')(1));
    await act(async () => jest.advanceTimersByTimeAsync(wait));
    expect(keptOf()).toEqual([]);
    const again = lichessWaits();
    await act(async () => button(/^Open the page again/)!.click());
    again([1, 2].map(played('1. a3 a6')).join(''));
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    const saved = parseProfile(localStorage.getItem('profile/lichess/ned') ?? '');
    expect(saved?.games).toHaveLength(2);
    expect(host.querySelector('[aria-label^="Loading Ned\'s games"]')).toBeNull();
  },
);

it('loads every page when they open again right after two came and were removed', async () => {
  // lichess sends 100 games a page: here a full one of bullet games, which don't count, then the last.
  const bullet = played('1. a3 a6')(2).replace('180+2', '60+0').repeat(100);
  const last = played('1. a3 a6')(1);
  globalThis.fetch = async (address) => {
    const older = new URL(String(address)).searchParams.has('until');
    return { ok: true, status: 200, text: async () => (older ? last : bullet) } as Response;
  };
  const removeAndOpenAgain = async () => {
    await act(async () => button(/^Remove Ned/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(10));
    expect(keptOf()).toEqual([]);
    await act(async () => button(/^Open the page again/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(100));
    const saved = parseProfile(localStorage.getItem('profile/lichess/ned') ?? '');
    expect(saved?.games).toHaveLength(1);
    expect(host.querySelector('[aria-label^="Loading Ned\'s games"]')).toBeNull();
  };
  await open(JUDGED);
  await removeAndOpenAgain();
  await removeAndOpenAgain();
});

it('asks a site that is down no more often after their games were removed', async () => {
  const answer = lichessWaits();
  await open(JUDGED, GAMES, FIXTURE_INDEX, undefined, { lichess: NED }, false);
  await act(async () => button(/^Remove Ned/)!.click());
  answer(played('1. a3 a6')(1));
  await act(async () => jest.advanceTimersByTimeAsync(100));
  const down = jest.fn(async () => ({ ok: false, status: 503, text: async () => '' }) as Response);
  globalThis.fetch = down;
  for (let visit = 0; visit < 3; visit++) {
    await act(async () => button(/^Open the page again/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(2000));
  }
  expect(down).toHaveBeenCalledTimes(1);
  expect(button(/^Try again/)).toBeDefined();
});

describe('traps opponents could set', () => {
  const STAFFORD = readShippedLesson('stafford');
  const openTrapped = () => open({}, times(2, TRAPPED), lessonIndex([STAFFORD]));
  const NO_TRAPS = 'None found in the openings your moves allow.';

  it('lists those their moves lead to', async () => {
    jest.spyOn(LESSONS, 'stafford').mockResolvedValue({ default: STAFFORD });
    await openTrapped();
    expect(host.textContent).toContain('Pin that backfires');
    expect(host.textContent).toContain('2 of your 2 games');
    expect(host.textContent).not.toContain('left to look through');
    await act(async () => button(/^Practice a better move than 6.Bg5/)!.click());
    expect(mockPush).toHaveBeenCalledWith(
      reviewHref(TRAPPED.moves, 'white', undefined, { ply: 11, mode: 'practice' }),
    );
  });

  it('says so where they lead to none', async () => {
    jest.spyOn(LESSONS, 'stafford').mockResolvedValue({ default: STAFFORD });
    const clear = game('white', 'e4', 'e5', 'Nf3', 'Nf6', 'd3');
    await open({}, [clear, ...times(3, game('white', 'e4', 'e5', 'Nf3'))], lessonIndex([STAFFORD]));
    expect(host.textContent).toContain(NO_TRAPS);
  });

  /** What the card says that offers to practice a better move than `mistake`. */
  const card = (mistake: string) => {
    const practice = `[aria-label="Practice a better move than ${mistake}"]`;
    let box = host.querySelector(practice)!.parentElement!;
    while (!box.textContent!.includes('You allow it')) box = box.parentElement!;
    return box.textContent!;
  };
  const FIVE = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6'];

  it("tells Maia's guess from a count, and whose moves count where theirs end", async () => {
    const BLACKMAR = readShippedLesson('blackmar-diemer');
    jest.spyOn(LESSONS, 'blackmar-diemer').mockResolvedValue({ default: BLACKMAR });
    const played = game(
      'black',
      ...['e4', 'd5', 'd4', 'c6', 'exd5', 'cxd5', 'c4', 'dxc4', 'Bxc4', 'Nf6', 'Nf3', 'Bg4'],
    );
    await open({}, [played], lessonIndex([BLACKMAR]));
    const said = card('6...Bd7');
    expect(said).toContain('~37% play it at 1400–1599');
    expect(said).toContain(
      "Maia 1500's guess, as too few lichess players rated 1400–1599 have been here.",
    );
    expect(said).toContain(
      "Where none of your games go, as at 5...b5, it counts lichess players rated 1400–1599, or Maia 1500's guess where few of those go.",
    );
    // This card's own line is all theirs, yet another move order may count.
    expect(card('7...Bxd1')).toContain('Where none of your games go, it counts lichess players');
  });

  it.each([
    [undefined, '1400–1599'],
    [750, '1000–1199'],
    [1900, '1800–1999'],
    [2400, '1800–1999'],
  ])('names whom it counts for a learner rated %s: players rated %s', async (rating, players) => {
    jest.spyOn(LESSONS, 'stafford').mockResolvedValue({ default: STAFFORD });
    await open({}, [{ ...game('white', ...FIVE), rating }], lessonIndex([STAFFORD]));
    const said = card('7.O-O');
    expect(said).toMatch(new RegExp(`[^~\\d]\\d+% play it at ${players}`));
    expect(said).toContain(`Of lichess players rated ${players}, as none of your games got here.`);
  });

  it('marks one that depends on a move of one game, though they made its mistake in two', async () => {
    jest.spyOn(LESSONS, 'stafford').mockResolvedValue({ default: STAFFORD });
    const after = (reply: string) => game('white', ...FIVE, 'd3', 'Bc5', 'Bg5', 'Nxe4', reply);
    await open({}, [after('Bxd8'), after('Be3')], lessonIndex([STAFFORD]));
    const said = card('6.Bg5');
    expect(said).toContain('2 of your 2 games');
    expect(said).toContain('depends on a move you played in only one game');
    await act(async () => root!.unmount());
    await open({}, times(2, after('Bxd8')), lessonIndex([STAFFORD]));
    expect(card('6.Bg5')).not.toContain('in only one game');
  });

  it('counts the same players until newer games are looked through', async () => {
    const load = jest.spyOn(LESSONS, 'stafford').mockResolvedValue({ default: STAFFORD });
    await open({}, [game('white', ...FIVE)], lessonIndex([STAFFORD]));
    expect(card('7.O-O')).toContain('it counts lichess players rated 1400–1599');
    let loaded!: (lesson: { default: typeof STAFFORD }) => void;
    load.mockReturnValueOnce(new Promise((resolve) => (loaded = resolve)));
    // Its rated game tells their level, which nothing shown yet is counted at.
    await act(async () => button(/^Bring a game$/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(card('7.O-O')).toContain('it counts lichess players rated 1400–1599');
    await act(async () => loaded({ default: STAFFORD }));
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(card('6.Bg5')).toContain('it counts lichess players rated 1800–1999');
  });

  it('keeps them while newer games are looked through', async () => {
    const load = jest.spyOn(LESSONS, 'stafford').mockResolvedValue({ default: STAFFORD });
    await openTrapped();
    let loaded!: (lesson: { default: typeof STAFFORD }) => void;
    load.mockReturnValueOnce(new Promise((resolve) => (loaded = resolve)));
    await act(async () => button(/^Bring a game$/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(host.textContent).toContain('1 opening left to look through');
    expect(host.textContent).toContain('2 of your 2 games');
    await act(async () => loaded({ default: STAFFORD }));
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(host.textContent).toContain('3 of your 3 games');
  });

  it('reads no lesson behind another screen', async () => {
    const load = jest.spyOn(LESSONS, 'stafford').mockResolvedValue({ default: STAFFORD });
    await openTrapped();
    await act(async () => button(/^Another screen/)!.click());
    load.mockClear();
    await act(async () => button(/^Bring a game$/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(load).not.toHaveBeenCalled();
    await act(async () => button(/^Another screen/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(host.textContent).toContain('3 of your 3 games');
  });

  it('stops where it was once left, which is no failure, and starts again', async () => {
    const files: ((lesson: { default: typeof STAFFORD }) => void)[] = [];
    const load = jest
      .spyOn(LESSONS, 'stafford')
      .mockImplementation(() => new Promise((resolve) => files.push(resolve)));
    await openTrapped();
    await act(async () => button(/^Another screen/)!.click());
    await act(async () => files[0]({ default: STAFFORD }));
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => button(/^Another screen/)!.click());
    // What was read behind the other screen was dropped, so it is asked for again.
    expect(load).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('1 opening left to look through');
    await act(async () => files[1]({ default: STAFFORD }));
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(host.textContent).toContain('Pin that backfires');
    expect(host.textContent).not.toContain('could not be looked through');
  });

  it('says so when a lesson fails to load, and tries again', async () => {
    const load = jest.spyOn(LESSONS, 'stafford');
    load.mockResolvedValue({ default: STAFFORD }).mockRejectedValueOnce(new Error('offline'));
    await openTrapped();
    expect(host.textContent).toContain('Some openings could not be looked through.');
    expect(host.textContent).not.toContain(NO_TRAPS);
    await act(async () => button(/Try again/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(host.textContent).toContain('Pin that backfires');
  });

  it('shows what lessons that had failed bring only once all have answered', async () => {
    const SCANDINAVIAN = readShippedLesson('scandinavian');
    const offline = new Error('offline');
    jest
      .spyOn(LESSONS, 'stafford')
      .mockResolvedValue({ default: STAFFORD })
      .mockRejectedValueOnce(offline);
    let loaded!: (lesson: { default: typeof SCANDINAVIAN }) => void;
    jest
      .spyOn(LESSONS, 'scandinavian')
      .mockReturnValue(new Promise((resolve) => (loaded = resolve)))
      .mockRejectedValueOnce(offline);
    await open({}, times(2, TRAPPED), lessonIndex([STAFFORD, SCANDINAVIAN]));
    await act(async () => button(/Try again/)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(host.textContent).toContain('1 opening left to look through');
    expect(host.textContent).not.toContain('Pin that backfires');
    await act(async () => loaded({ default: SCANDINAVIAN }));
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(host.textContent).not.toContain('left to look through');
    expect(host.textContent).toContain('Pin that backfires');
  });
});

it('takes their games off the device', async () => {
  await open(JUDGED);
  await act(async () => button(/^Remove Ned/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(parseProfile(localStorage.getItem('profile/lichess/ned') ?? '')).toBeUndefined();
  expect(host.textContent).not.toContain('2...f6');
});

it('keeps each name taken away out until it is chosen again', async () => {
  await open(JUDGED, GAMES, FIXTURE_INDEX, undefined, {
    lichess: NED,
    chesscom: { username: 'Ada' },
  });
  await act(async () => button(/^Remove Ned/)!.click());
  await act(async () => button(/^Remove Ada/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(button(/^Remove/)).toBeUndefined();
  expect(host.querySelector('input')).not.toBeNull();
});
