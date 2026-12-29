// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DataProvider } from '@data-client/react';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { accountsText, parseAccounts } from '@/accounts/accounts';
import { storageKey } from '@/context/storage';
import { FIXTURE_INDEX } from '@/lesson/openings.fixture';
import { LessonIndexContext } from '@/resources/lesson';
import { reviewHref } from '@/review/address';
import { themes } from '@/theme/theme';

import { Importer } from './ImportPage';

// Its font needs Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
// The row's link, as asChild hands it on, and the king's push: each follows its href.
const mockFollow = jest.fn();
jest.mock('expo-router', () => ({
  Link: ({ href, children }: { href: unknown; children: { props: object } }) =>
    jest
      .requireActual<typeof import('react')>('react')
      .cloneElement(children as never, { onPress: () => mockFollow(href) }),
}));
jest.mock('@/components/navigation', () => ({ usePushUnlessNavigating: () => mockFollow }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PGN = `[White "Lance5500"]
[Black "TryingHard87"]
[WhiteElo "1612"]
[BlackElo "1580"]
[Result "0-1"]
[Site "https://lichess.org/q7ZvsdUF"]

1. d4 d5 2. c4 c6 0-1`;
const MOVES = ['d2d4', 'd7d5', 'c2c4', 'c7c6'];
const ORIGIN = {
  players: { white: 'Lance5500', black: 'TryingHard87' },
  ratings: { white: 1612, black: 1580 },
  from: 'https://lichess.org/q7ZvsdUF',
  result: '0-1',
} as const;
/** The lesson the game plays into as each side, in `FIXTURE_INDEX`. */
const LESSONS = { white: 'london', black: 'slav' } as const;
/** The game's review, at its start (no ply), in that lesson. */
const opened = (side: 'white' | 'black') => reviewHref(MOVES, side, LESSONS[side], ORIGIN);

/**
 * The sites, as the page asks them: lichess answers every request with one
 * status and body (`lichess`), chess.com each address from its routes
 * (`chesscom`), else 404. The addresses asked are kept.
 */
let asked: string[] = [];
let lichessAnswer = { status: 200, body: PGN };
let chesscomRoutes: Record<string, { json: unknown }> = {};
function lichess(status: number, body = '') {
  lichessAnswer = { status, body };
}
function chesscom(routes: Record<string, { json: unknown }>) {
  chesscomRoutes = routes;
}
/** The paths asked of `host`, in order. */
const askedOf = (host: string) =>
  asked.map((url) => new URL(url)).flatMap((url) => (url.host === host ? [url.pathname] : []));

const CHESSCOM = 'https://api.chess.com/pub/player';
/** A chess.com month holding one live game, `id`, its PGN as chess.com writes it. */
const chesscomMonth = (white: string, black: string, id: number) => ({
  json: {
    games: [
      {
        pgn: `[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n[Link "https://www.chess.com/game/live/${id}"]\n\n1. e4 e5 2. Nf3 1-0`,
      },
    ],
  },
});

beforeEach(() => {
  localStorage.clear();
  mockFollow.mockClear();
  asked = [];
  lichess(200, PGN);
  chesscom({});
  globalThis.fetch = async (url: RequestInfo | URL) => {
    asked.push(String(url));
    const route = chesscomRoutes[String(url)];
    const { status, body } = new URL(String(url)).host.endsWith('chess.com')
      ? { status: route ? 200 : 404, body: JSON.stringify(route?.json) }
      : lichessAnswer;
    return { ok: status < 400, status, text: async () => body } as Response;
  };
});
afterEach(() => {
  jest.restoreAllMocks();
});

async function render(initial: string) {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <DataProvider>
        <LessonIndexContext value={FIXTURE_INDEX}>
          <SilkProvider theme={themes.dark}>
            <Importer initial={initial} />
          </SilkProvider>
        </LessonIndexContext>
      </DataProvider>,
    ),
  );
  // lichess's answer reaches the store a moment after its fetch resolves.
  await settle();
  return { host, unmount: () => act(() => root.unmount()) };
}

/** How long the page waits for typing to stop (`SETTLE_MS`), and a little more. */
const SETTLE = 900;

const settle = (ms = 0) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

const byLabel = (host: HTMLElement, label: string) =>
  host.querySelector<HTMLElement>(`[aria-label="${label}"]`);

/** The chess.com name kept on the device. */
const savedChesscom = () =>
  parseAccounts(localStorage.getItem(storageKey('accounts')) ?? '').chesscom;

/** Leaves the learner's chess.com name box. */
const leave = (host: HTMLElement) =>
  act(async () =>
    byLabel(host, 'Your chess.com name')!.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true }),
    ),
  );

/** Types `text` into the box, or into `field` (the box for whose chess.com game). */
function type(host: HTMLElement, text: string, field: 'textarea' | 'input' = 'textarea') {
  const box = host.querySelector(field)!;
  const prototype = field === 'textarea' ? HTMLTextAreaElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('Importer', () => {
  it('reads a pasted game into a row, with ratings, that opens its review as White, and its king as Black', async () => {
    const { host, unmount } = await render(PGN);
    expect(host.textContent).toContain('Lance5500 1612 – TryingHard87 1580');
    expect(byLabel(host, 'Lost')).not.toBeNull();
    act(() => byLabel(host, 'Review Lance5500 – TryingHard87 as White')!.click());
    expect(mockFollow).toHaveBeenLastCalledWith(opened('white'));
    act(() => byLabel(host, 'Review as Black')!.click());
    expect(mockFollow).toHaveBeenLastCalledWith(opened('black'));
    expect(asked).toEqual([]);
    unmount();
  });

  it('opens a game the signed-in player played as their side', async () => {
    localStorage.setItem(
      storageKey('accounts'),
      accountsText({ lichess: { username: 'tryinghard87', token: 'lip_token' } }),
    );
    const { host, unmount } = await render(PGN);
    expect(byLabel(host, 'Won')).not.toBeNull();
    expect(byLabel(host, 'Review Lance5500 – TryingHard87 as Black')).not.toBeNull();
    unmount();
  });

  it("fetches a lichess link's game, as the side its address ends in", async () => {
    const { host, unmount } = await render('lichess.org/q7ZvsdUFabcd/black');
    expect(new URL(asked[0]).pathname).toBe('/game/export/q7ZvsdUF');
    act(() => byLabel(host, 'Review Lance5500 – TryingHard87 as Black')!.click());
    expect(mockFollow).toHaveBeenLastCalledWith(opened('black'));
    unmount();
  });

  it("lists a player's games on both sites, each under its mark, each as the side they played", async () => {
    lichess(200, `${PGN}\n\n[White "TryingHard87"]\n[Black "erik"]\n\n1. e4 e5 *`);
    chesscom({
      [`${CHESSCOM}/tryinghard87/games/archives`]: {
        json: { archives: [`${CHESSCOM}/tryinghard87/games/2026/11`] },
      },
      [`${CHESSCOM}/tryinghard87/games/2026/11`]: chesscomMonth('TryingHard87', 'ana', 7),
    });
    const { host, unmount } = await render('TryingHard87');
    await settle();
    expect(askedOf('lichess.org')).toEqual(['/api/games/user/TryingHard87']);
    expect(byLabel(host, 'lichess')).not.toBeNull();
    expect(byLabel(host, 'Review Lance5500 – TryingHard87 as Black')).not.toBeNull();
    // A game no lesson of the side plays reviews without one.
    act(() => byLabel(host, 'Review TryingHard87 – erik as White')!.click());
    expect(mockFollow).toHaveBeenLastCalledWith(
      reviewHref(['e2e4', 'e7e5'], 'white', undefined, {
        players: { white: 'TryingHard87', black: 'erik' },
      }),
    );
    expect(byLabel(host, 'chess.com')).not.toBeNull();
    expect(byLabel(host, 'Review TryingHard87 – ana as White')).not.toBeNull();
    unmount();
  });

  it('leads to what to look out for, in the games of the name typed', async () => {
    const press = (host: HTMLElement) =>
      act(() =>
        Array.from(host.querySelectorAll<HTMLElement>('button, [role="button"]'))
          .find((button) => button.textContent!.includes('What to look out for'))!
          .click(),
      );
    const typed = await render('TryingHard87');
    press(typed.host);
    expect(mockFollow).toHaveBeenLastCalledWith({
      pathname: '/look-out',
      params: { name: 'TryingHard87' },
    });
    typed.unmount();
    const empty = await render('');
    press(empty.host);
    expect(mockFollow).toHaveBeenLastCalledWith({ pathname: '/look-out', params: {} });
    empty.unmount();
  });

  it("finds a chess.com link's game in the archive of the player named, as their side", async () => {
    chesscom({
      [`${CHESSCOM}/ana/games/archives`]: { json: { archives: [`${CHESSCOM}/ana/games/2026/11`] } },
      [`${CHESSCOM}/ana/games/2026/11`]: chesscomMonth('erik', 'Ana', 186299800014),
    });
    const { host, unmount } = await render('https://www.chess.com/game/live/186299800014');
    // Nothing is asked until the box for whose game names a player.
    expect(byLabel(host, 'Whose chess.com game')).not.toBeNull();
    expect(asked).toEqual([]);
    type(host, 'ana', 'input');
    await settle(SETTLE);
    await settle();
    expect(askedOf('api.chess.com')).toEqual([
      '/pub/player/ana/games/archives',
      '/pub/player/ana/games/2026/11',
    ]);
    expect(byLabel(host, 'Review erik – Ana as Black')).not.toBeNull();
    unmount();
  });

  it('remembers the name that finds a chess.com game, and asks with it for the next link', async () => {
    chesscom({
      [`${CHESSCOM}/ana/games/archives`]: { json: { archives: [`${CHESSCOM}/ana/games/2026/11`] } },
      [`${CHESSCOM}/ana/games/2026/11`]: chesscomMonth('erik', 'Ana', 186299800014),
    });
    const first = await render('https://www.chess.com/game/live/186299800014');
    type(first.host, 'ana', 'input');
    await settle(SETTLE);
    await settle();
    expect(savedChesscom()).toEqual({ username: 'ana' });
    first.unmount();
    asked = [];
    // A new page asks at once, as the learner, with nothing typed.
    const { host, unmount } = await render('chess.com/game/live/186299800014');
    await settle(SETTLE);
    await settle();
    expect(askedOf('api.chess.com')[0]).toBe('/pub/player/ana/games/archives');
    expect(byLabel(host, 'Review erik – Ana as Black')).not.toBeNull();
    unmount();
  });

  it("opens on the learner's own games, lichess's while signed in and chess.com's by its name", async () => {
    localStorage.setItem(
      storageKey('accounts'),
      accountsText({
        lichess: { username: 'TryingHard87', token: 'lip_token' },
        chesscom: { username: 'ana' },
      }),
    );
    chesscom({
      [`${CHESSCOM}/ana/games/archives`]: { json: { archives: [`${CHESSCOM}/ana/games/2026/11`] } },
      [`${CHESSCOM}/ana/games/2026/11`]: chesscomMonth('erik', 'Ana', 7),
    });
    const { host, unmount } = await render('');
    await settle();
    expect(askedOf('lichess.org')).toEqual(['/api/games/user/TryingHard87']);
    expect(byLabel(host, 'Review Lance5500 – TryingHard87 as Black')).not.toBeNull();
    expect(byLabel(host, 'Review erik – Ana as Black')).not.toBeNull();
    // A pasted game the learner played on chess.com opens as their side too.
    type(host, PGN.replace('TryingHard87', 'ANA'));
    expect(byLabel(host, 'Review Lance5500 – ANA as Black')).not.toBeNull();
    unmount();
  });

  it('keeps the chess.com name typed with nothing in the box, and forgets it when cleared', async () => {
    chesscom({
      [`${CHESSCOM}/ana/games/archives`]: { json: { archives: [`${CHESSCOM}/ana/games/2026/11`] } },
      [`${CHESSCOM}/ana/games/2026/11`]: chesscomMonth('erik', 'Ana', 7),
    });
    const { host, unmount } = await render('');
    // Signed out of lichess: chess.com's box alone.
    expect(byLabel(host, 'lichess')).toBeNull();
    type(host, 'ana', 'input');
    await settle(SETTLE);
    await settle();
    expect(savedChesscom()).toEqual({ username: 'ana' });
    expect(byLabel(host, 'Review erik – Ana as Black')).not.toBeNull();
    type(host, '', 'input');
    await settle(SETTLE);
    await settle();
    expect(savedChesscom()).toBeUndefined();
    expect(byLabel(host, 'Review erik – Ana as Black')).toBeNull();
    unmount();
  });

  it('marks a chess.com name chess.com would refuse, and keeps the saved one', async () => {
    localStorage.setItem(storageKey('accounts'), accountsText({ chesscom: { username: 'ana' } }));
    const { host, unmount } = await render('');
    type(host, 'a b', 'input');
    await settle(SETTLE);
    await settle();
    const box = byLabel(host, 'Your chess.com name')!;
    // Leaving the box keeps the refused name in it, still marked.
    await leave(host);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect((box as HTMLInputElement).value).toBe('a b');
    expect(savedChesscom()).toEqual({ username: 'ana' });
    unmount();
  });

  it('keeps a typed chess.com name at once when the box is left', async () => {
    const { host, unmount } = await render('');
    type(host, 'ana', 'input');
    await leave(host);
    expect(savedChesscom()).toEqual({ username: 'ana' });
    unmount();
  });

  it('writes nothing on leaving the box with the name already kept', async () => {
    localStorage.setItem(storageKey('accounts'), accountsText({ chesscom: { username: 'ana' } }));
    const { host, unmount } = await render('');
    // Only a trailing space apart from the kept name.
    type(host, 'ana ', 'input');
    const write = jest.spyOn(Storage.prototype, 'setItem');
    await leave(host);
    expect(write).not.toHaveBeenCalled();
    expect((byLabel(host, 'Your chess.com name') as HTMLInputElement).value).toBe('ana');
    unmount();
  });

  it('hands the box back to the saved name once typing stops, so leaving writes nothing more', async () => {
    const { host, unmount } = await render('');
    type(host, 'zara ', 'input');
    await settle(SETTLE);
    await settle();
    expect(savedChesscom()).toEqual({ username: 'zara' });
    // The trailing space keeps the draft unlike the saved name, so 'zara' in the
    // box can only be the hand-back; with no draft left, leaving has nothing to write.
    expect((byLabel(host, 'Your chess.com name') as HTMLInputElement).value).toBe('zara');
    const write = jest.spyOn(Storage.prototype, 'setItem');
    await leave(host);
    expect(write).not.toHaveBeenCalled();
    unmount();
  });

  it('asks each site once typing stops', async () => {
    const { host, unmount } = await render('');
    type(host, 'eri');
    type(host, 'erik');
    await settle(300);
    expect(asked).toEqual([]);
    await settle(600);
    await settle();
    // At the same time, so in either order.
    expect(asked.map((url) => new URL(url).pathname).sort()).toEqual([
      '/api/games/user/erik',
      '/pub/player/erik/games/archives',
    ]);
    unmount();
  });

  it('says why each site gave nothing, and asks that site again on a press', async () => {
    lichess(404);
    // React reports the error its boundary caught.
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { host, unmount } = await render('nobody');
    expect(host.textContent).toContain('No lichess player by that name.');
    expect(host.textContent).toContain('No chess.com player by that name.');
    lichess(200, PGN);
    // lichess's list comes first.
    await act(async () => byLabel(host, 'Try again')!.click());
    await settle();
    expect(askedOf('lichess.org')).toHaveLength(2);
    expect(askedOf('api.chess.com')).toHaveLength(1);
    expect(host.textContent).toContain('Lance5500 1612 – TryingHard87 1580');
    unmount();
  });

  it('shows the spinner, not the failure, while a press asks a site again', async () => {
    lichess(404);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { host, unmount } = await render('https://lichess.org/q7ZvsdUF');
    expect(host.textContent).toContain('No lichess game with that link.');
    // lichess answers the press only when the test says so.
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const fetchNow = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      await answered;
      return fetchNow(url, init);
    };
    lichess(200, PGN);
    await act(async () => byLabel(host, 'Try again')!.click());
    expect(host.textContent).not.toContain('No lichess game with that link.');
    expect(byLabel(host, 'Try again')).toBeNull();
    expect(byLabel(host, 'Asking lichess')).not.toBeNull();
    answer();
    await settle();
    expect(host.textContent).toContain('Lance5500 1612 – TryingHard87 1580');
    unmount();
  });

  it('shows no row for text that holds no game, and disables a variant', async () => {
    const empty = await render('hello there');
    expect(empty.host.querySelector('[role="link"]')).toBeNull();
    empty.unmount();
    const variant = await render('[Variant "Chess960"]\n\n1. e4 e5 *');
    expect(variant.host.querySelector('[role="link"]')?.getAttribute('aria-disabled')).toBe('true');
    variant.unmount();
  });
});
