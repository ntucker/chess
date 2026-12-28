// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { DataProvider, getDefaultManagers, useController } from '@data-client/react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { accountsText } from '@/accounts/accounts';
import { storageKey } from '@/context/storage';
import type { Lesson } from '@/lesson/lesson';
import { uciLine } from '@/lesson/lesson.fixture';
import { FIXTURE_INDEX, FIXTURE_LESSONS } from '@/lesson/openings.fixture';
import { type Judgement, repeatedMoves } from '@/profile/lookOut';
import { parseProfile, type ProfileGame, profileText } from '@/profile/profile';
import { game, profileOf } from '@/profile/profile.fixture';
import { LESSONS, LessonIndexContext } from '@/resources/lesson';
import { AnalysisManager } from '@/resources/analysis';
import { signOutLichess } from '@/resources/accounts';
import { reviewHref } from '@/review/address';
import { ProfileLoader } from '@/components/opponent/ProfileLoader';
import { SettingsProvider } from '@/settings/SettingsProvider';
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
const FINE: Judgement = { before: 0.5, loss: 0, best: 'e7e5' };
/** What Stockfish made of each move of `GAMES`, by its SAN. */
const JUDGED: Record<string, Judgement> = {
  [uciLine('d4', 'd5')[1]]: FINE,
  [uciLine('e4', 'e5')[1]]: FINE,
  c7c6: { before: 0.5, loss: 0.1, best: 'e7e6' },
  f7f6: { before: 0.45, loss: 0.15, best: 'b8c6' },
};

function SignOut() {
  const ctrl = useController();
  return <button onClick={() => void ctrl.fetch(signOutLichess)}>Sign out</button>;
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

/** Opens the page for Ned, signed in with lichess, whose games and `judged` moves the device keeps, or for `name`; signed in as `accounts` says. */
async function open(
  judged: Record<string, Judgement>,
  games = GAMES,
  index = FIXTURE_INDEX,
  name?: string,
  accounts: Parameters<typeof accountsText>[0] = { lichess: NED },
) {
  localStorage.setItem(storageKey('accounts'), accountsText(accounts));
  localStorage.setItem(
    'profile/lichess/ned',
    profileText({ ...profileOf(...games), complete: true }),
  );
  const kept = repeatedMoves(games).flatMap(({ id, uci }) =>
    judged[uci] ? [[id, judged[uci]] as const] : [],
  );
  localStorage.setItem('judgements', JSON.stringify(Object.fromEntries(kept)));
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <DataProvider managers={() => [new AnalysisManager(), ...getDefaultManagers()]}>
        <LessonIndexContext value={index}>
          <SilkProvider theme={themes.dark}>
            <SettingsProvider>
              <ProfileLoader />
              <SignOut />
              <LookOut name={name} />
            </SettingsProvider>
          </SilkProvider>
        </LessonIndexContext>
      </DataProvider>,
    ),
  );
  await act(async () => jest.advanceTimersByTimeAsync(1000));
}
const button = (name: RegExp) =>
  [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"]')].find(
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

/** The lists' headings, in the page's order. */
const headings = () =>
  Array.from(host.querySelectorAll('[role="heading"]'), ({ textContent }) => textContent);
const COSTLY = 'Moves you keep playing that cost you';

it('puts the moves that cost them last, where Stockfish adds to them below everything else', async () => {
  await open({ f7f6: JUDGED.f7f6 });
  expect(headings().at(-1)).toBe(COSTLY);
  // Six games say nothing of how they score.
  expect(host.textContent).toContain('No opening yet that you played in 10 or more rated games.');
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

it('leaves out a move whose lesson fails to load, says so, and tries again', async () => {
  jest.spyOn(LESSONS, 'caro-kann').mockRejectedValueOnce(new Error('offline'));
  await open(JUDGED);
  expect(host.textContent).not.toContain('2...f6');
  expect(host.textContent).toContain('Some of your moves could not be checked.');
  await act(async () => button(/Try again/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).toContain('2...f6');
  expect(host.textContent).not.toContain('could not be checked');
});

/** A game of someone named Olga. */
const OLGA =
  '[Event "Rated"]\n[White "Olga"]\n[Black "Anna"]\n[TimeControl "180+2"]\n\n1. e4 e5 *\n\n';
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
  await act(async () => button(/^Ned$/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(host.textContent).toContain('2...f6');
  expect(chips()).toEqual(['Olga', 'Ned']);
  expect(keptOf()).toEqual(['profile/lichess/ned', 'profile/lichess/olga']);
  await act(async () => button(/^Olga$/)!.click());
  await act(async () => button(/^Remove Olga/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(chips()).toEqual(['Ned']);
  expect(keptOf()).toEqual(['profile/lichess/ned']);
});

it('keeps their account away while they look at another name and take that away too', async () => {
  await openTyped();
  for (const name of [/^Ned$/, /^Remove Ned/, /^Olga$/, /^Remove Olga/]) {
    await act(async () => button(name)!.click());
    await act(async () => jest.advanceTimersByTimeAsync(1000));
  }
  expect(host.textContent).not.toContain('2...f6');
  expect(button(/^Remove/)).toBeUndefined();
});

it('takes away a chess.com name for good, though it is also their account there', async () => {
  globalThis.fetch = async (address) => {
    const { host: site, pathname } = new URL(String(address));
    if (site !== 'api.chess.com')
      return { ok: false, status: 404, text: async () => '' } as Response;
    const archive = 'https://api.chess.com/pub/player/olga/games/2026/12';
    const body = pathname.endsWith('/archives')
      ? { archives: [archive] }
      : { games: [{ rules: 'chess', pgn: OLGA }] };
    const text = JSON.stringify(body);
    return { ok: true, status: 200, text: async () => text, json: async () => body } as Response;
  };
  await open(JUDGED, GAMES, FIXTURE_INDEX, 'Olga');
  await act(async () => button(/^Look at the games of Olga from chess.com/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(chips()).toEqual(['Olga', 'Ned']);
  await act(async () => button(/^Remove Olga/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(chips()).toEqual(['Ned']);
  expect(keptOf()).toEqual(['profile/lichess/ned']);
});

it("takes an account's games off the device when they sign out", async () => {
  await open(JUDGED);
  expect(keptOf()).toEqual(['profile/lichess/ned']);
  await act(async () => button(/^Sign out/)!.click());
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(keptOf()).toEqual([]);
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
