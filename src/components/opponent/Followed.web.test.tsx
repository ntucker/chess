// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { DataProvider, getDefaultManagers } from '@data-client/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { accountsText, parseAccounts } from '@/accounts/accounts';
import { AccountsSync } from '@/resources/accounts';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { RowKeeper } from '@/theme/Narrow';
import { themes } from '@/theme/theme';

import { ProfileChoice } from './ProfileChoice';

// Its font loads through Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
/** What each sign-in asked lichess for. */
const mockScopes: (readonly string[])[] = [];
jest.mock('expo-auth-session', () => ({
  ResponseType: { Code: 'code' },
  useAuthRequest: ({ state = 'first', scopes }: { state?: string; scopes: string[] }) => [
    { state, codeVerifier: 'verifier', redirectUri: 'http://localhost/lichess' },
    null,
    async () => {
      mockScopes.push(scopes);
      return { type: 'success', params: { code: 'code' } };
    },
  ],
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const answered = (status: number, body: string) =>
  ({
    ok: status < 400,
    status,
    text: async () => body,
    json: async () => JSON.parse(body),
  }) as Response;
const player = (username: string, rating: number) =>
  JSON.stringify({ username, perfs: { blitz: { games: 9, rating } } });

let root: Root | undefined;
let host: HTMLElement;
/** How lichess answers who a token's owner follows; it refuses `lip_old`, from before the app asked for this. */
let following: () => Response;
/** How each request to lichess for or about a token was sent. */
let tokenAsks: (string | undefined)[];

/** The scroll view around the search. */
const keeper = { show: jest.fn(), hold: jest.fn(), reshow: jest.fn(), scrollOffset: () => 0 };

const realFetch = globalThis.fetch;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  mockScopes.length = 0;
  tokenAsks = [];
  following = () => answered(200, [player('Zoe', 1720), player('ned', 1437)].join('\n'));
  globalThis.fetch = async (address, init) => {
    const { pathname } = new URL(String(address));
    const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '');
    if (pathname === '/api/token') {
      tokenAsks.push(init?.method);
      return answered(200, '{"access_token":"lip_new"}');
    }
    if (pathname === '/api/account') return answered(200, '{"username":"learner"}');
    if (pathname.endsWith('/players/1/index.json')) return answered(200, '{"players":[]}');
    if (pathname !== '/api/rel/following') return answered(404, '');
    return token === 'lip_old' ? answered(403, '{"error":"Missing scope"}') : following();
  };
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

const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));
const control = (name: RegExp) =>
  [...host.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"]')].find((found) =>
    name.test(found.getAttribute('aria-label') ?? found.textContent!),
  );
const press = async (name: RegExp) => {
  await act(async () => control(name)!.click());
  await pass(100);
};
const managers = () => [new AccountsSync(), ...getDefaultManagers()];
/** Opens the search, with the account `token` signed in, if any. */
async function open(token?: string) {
  if (token)
    localStorage.setItem('accounts', accountsText({ lichess: { username: 'learner', token } }));
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <DataProvider managers={managers}>
        <SilkProvider theme={themes.dark}>
          <SettingsProvider>
            <RowKeeper value={keeper}>
              <ProfileChoice />
            </RowKeeper>
          </SettingsProvider>
        </SilkProvider>
      </DataProvider>,
    ),
  );
  await pass(100);
  await press(/^Add a player/);
}
const type = async (name: string) => {
  const box = host.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, name);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const followed = () =>
  [...host.querySelectorAll('[aria-label*="whom you follow"]')].map((row) => row.textContent);
const account = () => parseAccounts(localStorage.getItem('accounts') ?? '').lichess;

describe('Followed', () => {
  it('lists who the learner follows, narrowed by what is typed, and plays as the one picked', async () => {
    await open('lip_new');
    expect(followed()).toEqual(['ned1437', 'Zoe1720']);
    // Nobody has to type, so a phone's keyboard stays away.
    expect(document.activeElement).not.toBe(host.querySelector('input'));
    await type('ZO');
    expect(followed()).toEqual(['Zoe1720']);
    await press(/^Practise against Zoe/);
    expect(JSON.parse(localStorage.getItem('settings')!)).toMatchObject({
      profile: { site: 'lichess', name: 'Zoe' },
    });
    expect(document.activeElement).toBe(control(/^Zoe$/));
    // Zoe is among the people to choose from now.
    await press(/^Add a player/);
    expect(followed()).toEqual(['ned1437']);
  });

  it('asks an account signed in before the app read this to sign in once more', async () => {
    await open('lip_old');
    expect(control(/Sign in once more/)).toBeDefined();
    expect(account()?.token).toBe('lip_old');
    await press(/Sign in once more/);
    expect(mockScopes).toEqual([['follow:read']]);
    expect(followed()).toEqual(['ned1437', 'Zoe1720']);
    expect(account()?.token).toBe('lip_new');
    // The replaced token isn't revoked (`signInLichess`).
    expect(tokenAsks).toEqual(['POST']);
  });

  it('offers signing in, and the search by name, to a learner with no account', async () => {
    await open();
    // A finger's keyboard would cover the players to choose from.
    expect(host.querySelector('input')).not.toBeNull();
    expect(document.activeElement).not.toBe(host.querySelector('input'));
    await press(/Sign in to pick from them/);
    expect(followed()).toEqual(['ned1437', 'Zoe1720']);
  });

  it('has the box ready to type in where there is a mouse', async () => {
    const { matchMedia } = window;
    window.matchMedia = (media) => ({
      ...matchMedia(media),
      matches: media === '(hover: hover)',
    });
    try {
      await open();
      expect(document.activeElement).toBe(host.querySelector('input'));
    } finally {
      window.matchMedia = matchMedia;
    }
  });

  it('says that nobody is followed, or why lichess gave no list', async () => {
    following = () => answered(200, '');
    await open('lip_new');
    expect(host.textContent).toContain('You follow nobody on lichess yet.');
    await press(/^Stop adding/);
    await pass(120_000);
    following = () => answered(429, '');
    await press(/^Add a player/);
    expect(host.textContent).toContain('lichess asked to wait a minute.');
    following = () => answered(200, player('ned', 1437));
    await press(/^Try again/);
    expect(followed()).toEqual(['ned1437']);
  });

  it('asks for a new sign-in by itself, whatever the last one failed with', async () => {
    following = () => answered(429, '');
    await open('lip_other');
    following = () => answered(200, player('ned', 1437));
    // Signed in again elsewhere, which this tab hears of from its storage.
    const now = accountsText({ lichess: { username: 'learner', token: 'lip_new' } });
    localStorage.setItem('accounts', now);
    await act(async () =>
      window.dispatchEvent(new StorageEvent('storage', { key: 'accounts', newValue: now })),
    );
    await pass(100);
    expect(followed()).toEqual(['ned1437']);
  });

  it('takes part of a name, and refuses what no name has in it', async () => {
    await open('lip_new');
    const invalid = () => host.querySelector('input')!.getAttribute('aria-invalid') === 'true';
    await type('z');
    await pass(1000);
    expect([followed(), invalid()]).toEqual([['Zoe1720'], false]);
    await type('z (b');
    await pass(1000);
    expect(invalid()).toBe(false);
    await type('z!');
    await pass(1000);
    expect(invalid()).toBe(true);
  });

  it('draws the first fifty of many, and finds the rest by name', async () => {
    const names = Array.from({ length: 60 }, (_, n) => `p${String(n).padStart(2, '0')}`);
    following = () => answered(200, names.map((name) => player(name, 1500)).join('\n'));
    await open('lip_new');
    expect(followed()).toHaveLength(50);
    expect(host.textContent).toContain('10 more: type part of a name.');
    await type('p59');
    expect(followed()).toEqual(['p591500']);
  });

  it('comes into view with each letter typed, and leaves a scroll after that alone', async () => {
    await open('lip_new');
    keeper.show.mockClear();
    await type('ne');
    expect(keeper.show).toHaveBeenCalledTimes(1);
    // Once the sites answer, the learner may be scrolling the people found.
    await pass(1000);
    expect(host.textContent).toContain('No chess.com player by that name.');
    expect(keeper.show).toHaveBeenCalledTimes(1);
  });
});
