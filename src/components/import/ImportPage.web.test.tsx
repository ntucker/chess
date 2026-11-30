// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DataProvider } from '@data-client/react';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { accountsText } from '@/accounts/accounts';
import { storageKey } from '@/context/storage';
import { positionHref } from '@/review/address';
import { themes } from '@/theme/theme';

import { Importer } from './ImportPage';

// Its font needs Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@expo/vector-icons/Ionicons', () => () => null);
// The row's link, as asChild hands it on, and the king's push: each follows its href.
const mockFollow = jest.fn();
jest.mock('expo-router', () => ({
  Link: ({ href, children }: { href: unknown; children: { props: object } }) =>
    jest
      .requireActual<typeof import('react')>('react')
      .cloneElement(children as never, { onPress: () => mockFollow(href) }),
  useRouter: () => ({ push: mockFollow }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PGN = `[White "Lance5500"]
[Black "TryingHard87"]
[Result "0-1"]
[Site "https://lichess.org/q7ZvsdUF"]

1. d4 d5 2. c4 c6 0-1`;
const MOVES = ['d2d4', 'd7d5', 'c2c4', 'c7c6'];
const ORIGIN = {
  players: { white: 'Lance5500', black: 'TryingHard87' },
  from: 'https://lichess.org/q7ZvsdUF',
  result: '0-1',
} as const;
const opened = (side: 'white' | 'black') => positionHref(MOVES, 4, side, undefined, ORIGIN);

/** lichess, answering every request with `status` and `body`; the addresses asked are kept. */
let asked: string[] = [];
function lichess(status: number, body = '') {
  globalThis.fetch = async (url: RequestInfo | URL) => {
    asked.push(String(url));
    return { ok: status < 400, status, text: async () => body } as Response;
  };
}

beforeEach(() => {
  localStorage.clear();
  mockFollow.mockClear();
  asked = [];
  lichess(200, PGN);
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
        <SilkProvider theme={themes.dark}>
          <Importer initial={initial} />
        </SilkProvider>
      </DataProvider>,
    ),
  );
  // lichess's answer reaches the store a moment after its fetch resolves.
  await settle();
  return { host, unmount: () => act(() => root.unmount()) };
}

const settle = (ms = 0) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

const byLabel = (host: HTMLElement, label: string) =>
  host.querySelector<HTMLElement>(`[aria-label="${label}"]`);

function type(host: HTMLElement, text: string) {
  const box = host.querySelector('textarea')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('Importer', () => {
  it('reads a pasted game into a row that opens it on the board as White, and its king as Black', async () => {
    const { host, unmount } = await render(PGN);
    expect(host.textContent).toContain('Lance5500 – TryingHard87');
    expect(byLabel(host, 'Lost')).not.toBeNull();
    act(() => byLabel(host, 'Open Lance5500 – TryingHard87 as White')!.click());
    expect(mockFollow).toHaveBeenLastCalledWith(opened('white'));
    act(() => byLabel(host, 'Open as Black')!.click());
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
    expect(byLabel(host, 'Open Lance5500 – TryingHard87 as Black')).not.toBeNull();
    unmount();
  });

  it("fetches a lichess link's game, as the side its address ends in", async () => {
    const { host, unmount } = await render('lichess.org/q7ZvsdUFabcd/black');
    expect(new URL(asked[0]).pathname).toBe('/game/export/q7ZvsdUF');
    act(() => byLabel(host, 'Open Lance5500 – TryingHard87 as Black')!.click());
    expect(mockFollow).toHaveBeenLastCalledWith(opened('black'));
    unmount();
  });

  it("lists a lichess player's games under lichess's mark, each as the side they played", async () => {
    lichess(200, `${PGN}\n\n[White "TryingHard87"]\n[Black "erik"]\n\n1. e4 e5 *`);
    const { host, unmount } = await render('TryingHard87');
    expect(new URL(asked[0]).pathname).toBe('/api/games/user/TryingHard87');
    expect(byLabel(host, 'lichess')).not.toBeNull();
    expect(byLabel(host, 'Open Lance5500 – TryingHard87 as Black')).not.toBeNull();
    expect(byLabel(host, 'Open TryingHard87 – erik as White')).not.toBeNull();
    unmount();
  });

  it('asks lichess once typing stops', async () => {
    const { host, unmount } = await render('');
    type(host, 'eri');
    type(host, 'erik');
    await settle(300);
    expect(asked).toEqual([]);
    await settle(600);
    await settle();
    expect(asked.map((url) => new URL(url).pathname)).toEqual(['/api/games/user/erik']);
    unmount();
  });

  it('says why lichess gave nothing, and asks again on a press', async () => {
    lichess(404);
    // React reports the error its boundary caught.
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { host, unmount } = await render('nobody');
    expect(host.textContent).toContain('No lichess player by that name.');
    lichess(200, PGN);
    // A failure is kept for a second (Data Client's errorExpiryLength), so ask again after it.
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 2000);
    await act(async () => byLabel(host, 'Try again')!.click());
    await settle();
    expect(asked).toHaveLength(2);
    expect(host.textContent).toContain('Lance5500 – TryingHard87');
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
