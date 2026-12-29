// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { DataProvider, getDefaultManagers } from '@data-client/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { OpponentPicker } from '@/components/OpponentPicker';
import { parseHabits } from '@/profile/habits';
import { parseProfile, profileText } from '@/profile/profile';
import { ProfilesSync } from '@/resources/profiles';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { ProfileLoader } from './ProfileLoader';

// Its font loads through Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
// Its networks are files that only Metro resolves.
jest.mock('@/maia/engine', () => ({
  maiaExpects: async () => ({ shares: { e2e4: 1 }, fingerprint: new Float32Array(64).fill(1) }),
}));
// The search offers signing in to lichess, whose request needs the browser's crypto (Followed.web.test.tsx).
jest.mock('expo-auth-session', () => ({
  ResponseType: { Code: 'code' },
  useAuthRequest: () => [null, null, async () => ({ type: 'dismiss' })],
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Ned's games on lichess, newest first: `count`, a second apart, alternately as White and Black. */
const pgns = (count: number) =>
  Array.from({ length: count }, (_, n) => {
    const time = new Date((1700000000 - n) * 1000).toISOString();
    const [mine, other] = n % 2 ? ['Black', 'White'] : ['White', 'Black'];
    return `[Event "Rated"]\n[${mine} "Ned"]\n[${other} "Anna"]\n[${mine}Elo "1437"]\n[UTCDate "${time.slice(0, 10).replaceAll('-', '.')}"]\n[UTCTime "${time.slice(11, 19)}"]\n[TimeControl "180+2"]\n\n1. e4 e5 *\n\n`;
  });

/** What fetching gives; jsdom has no Response of its own. */
const answered = (body: string, status = 200) =>
  ({ ok: status < 400, status, text: async () => body }) as Response;

const managers = () => [new ProfilesSync(), ...getDefaultManagers()];

let root: Root | undefined;
let host: HTMLElement;
/** What each page of games asked of lichess answers, in order: the next, until released, waits. */
let pages: (() => Response | Promise<Response>)[] = [];

const realFetch = globalThis.fetch;
beforeEach(async () => {
  jest.useFakeTimers();
  // React reports each lookup that fails, as chess.com's does here.
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  pages = [];
  globalThis.fetch = async (address: RequestInfo | URL) => {
    const url = new URL(String(address));
    if (url.host !== 'lichess.org') return answered('', 404);
    // Import's list, which the search reads.
    if (!url.searchParams.has('perfType')) return answered(pgns(20).join(''));
    return pages.shift()!();
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <DataProvider managers={managers}>
        <SilkProvider theme={themes.dark}>
          <SettingsProvider>
            <OpponentPicker />
            <ProfileLoader />
          </SettingsProvider>
        </SilkProvider>
      </DataProvider>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root?.unmount());
  host.remove();
  globalThis.fetch = realFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const popover = () => document.querySelector<HTMLElement>('[role="dialog"]');
const named = (name: string | RegExp) =>
  [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"]')].find(
    (control) => {
      const label = control.getAttribute('aria-label') ?? control.textContent!;
      return typeof name === 'string' ? label === name : name.test(label);
    },
  );
const press = (name: string | RegExp) => act(async () => named(name)!.click());
const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));
const settings = () => JSON.parse(localStorage.getItem('settings') ?? '{}');
const saved = () => parseProfile(localStorage.getItem('profile/lichess/ned') ?? '');

/** Types a name into the search and waits for the sites. */
async function search(name: string) {
  await press('Add a player');
  const box = document.querySelector<HTMLInputElement>('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, name);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await pass(1000);
}
/** Opens the opponent's popover and picks Ned from lichess. */
async function pickNed() {
  await act(async () => host.querySelector<HTMLElement>('[aria-expanded]')!.click());
  await search('ned');
  await press('Practise against Ned from lichess');
  await pass(100);
}

describe('ProfileChoice', () => {
  it('finds a name on each site, and plays as the one picked, near their rating', async () => {
    pages = [() => answered(pgns(100).join('')), () => answered(pgns(130).slice(99).join(''))];
    await act(async () => host.querySelector<HTMLElement>('[aria-expanded]')!.click());
    await search('ned');
    expect(popover()!.textContent).toContain('No chess.com player by that name.');
    await press('Practise against Ned from lichess');
    expect(settings()).toMatchObject({ profile: { site: 'lichess', name: 'Ned' }, opponent: 1500 });
    await pass(100);
    // Both pages, whose edge repeats a game.
    expect(popover()!.textContent).toContain('1437 · 130 games');
    expect(popover()!.textContent).toContain('65 as White and 65 as Black');
    expect(popover()!.textContent).toContain("Where their games don't say");
    expect(saved()!.games).toHaveLength(130);
    expect(named('Load older games')!.getAttribute('aria-disabled')).toBe('true');

    await press('Anyone');
    expect(settings().profile).toBeUndefined();
    expect(popover()!.textContent).toContain('Opponent strength');
    await press('Ned');
    expect(settings().profile).toEqual({ site: 'lichess', name: 'Ned' });
  });

  it('keeps a strength of theirs, near their rating until another is set, beside the one for anyone', async () => {
    pages = [() => answered(pgns(5).join(''))];
    const strength = () =>
      popover()!.querySelector('[role="slider"]')!.getAttribute('aria-valuetext');
    await pickNed();
    expect(strength()).toBe('1400');
    const thumb = () => popover()!.querySelector('[role="slider"]')!;
    const right = () => new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true });
    await act(async () => thumb().dispatchEvent(right()));
    await act(async () => thumb().dispatchEvent(right()));
    expect(strength()).toMatch(/^1900/);
    expect(settings().people[0].level).toBe(1900);
    await press('Anyone');
    expect(strength()).toMatch(/^1500/);
    await press('Ned');
    expect(strength()).toMatch(/^1900/);
    expect(settings().opponent).toBe(1500);
  });

  it("offers a person's own strength again, whichever was open before", async () => {
    pages = [() => answered(pgns(5).join(''))];
    const thumb = () => popover()!.querySelector('[role="slider"]')!;
    const key = (name: string) =>
      act(async () =>
        thumb().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })),
      );
    await pickNed();
    await key('ArrowRight');
    await key('ArrowLeft');
    expect(thumb().getAttribute('aria-valuetext')).toBe('1400');
  });

  it('says why loading stopped, and goes on from there', async () => {
    pages = [
      () => answered(pgns(100).join('')),
      () => answered('', 429),
      () => answered(pgns(130).slice(99).join('')),
    ];
    await pickNed();
    expect(popover()!.textContent).toContain('100 games');
    expect(popover()!.textContent).toContain('lichess asked to wait a minute.');
    await press('Try again');
    await pass(100);
    expect(popover()!.textContent).toContain('130 games');
    expect(popover()!.textContent).not.toContain('lichess asked');
  });

  it('asks again by itself a minute after a page failed', async () => {
    pages = [() => answered('', 429), () => answered(pgns(5).join(''))];
    await pickNed();
    await pass(50_000);
    expect(popover()!.textContent).toContain('0 games');
    await pass(15_000);
    expect(popover()!.textContent).toContain('5 games');
  });

  it('shows the games another tab loaded', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    const ned = saved()!;
    const older = ned.games.map((game) => ({ ...game, at: game.at - 100 }));
    const text = profileText({ ...ned, games: [...ned.games, ...older] });
    localStorage.setItem('profile/lichess/ned', text);
    const event = new StorageEvent('storage', { key: 'profile/lichess/ned' });
    await act(async () => window.dispatchEvent(event));
    expect(popover()!.textContent).toContain('10 games');
  });

  describe('beside another tab', () => {
    const KEY = 'profile/lichess/ned';
    /** Ends the turn each lock is held for, by its name. */
    const ends = new Map<string, Promise<unknown>>();
    const request = <T,>(name: string, work: () => Promise<T>) => {
      const mine = (ends.get(name) ?? Promise.resolve()).then(work);
      ends.set(name, mine);
      return mine;
    };
    beforeEach(() => {
      Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
    });
    afterEach(() => {
      delete (navigator as { locks?: unknown }).locks;
      ends.clear();
    });

    /** Brings Ned's first games as the other tab is in the middle of a change to them, made by `change`. */
    async function whileChanging(change: () => void) {
      let answer = (_: Response) => {};
      pages = [() => new Promise((resolve) => (answer = resolve))];
      await pickNed();
      let done = () => {};
      void request('profile/ change', () => new Promise<void>((resolve) => (done = resolve)));
      await act(async () => answer(answered(pgns(5).join(''))));
      await pass(100);
      expect(saved()!.games).toHaveLength(0);
      change();
      await act(async () => done());
      await pass(100);
    }

    it('brings back no one the other removes', async () => {
      await whileChanging(() => localStorage.removeItem(KEY));
      expect(saved()).toBeUndefined();
    });

    it('keeps how many games the other asks for', async () => {
      await whileChanging(() =>
        localStorage.setItem(KEY, profileText({ ...saved()!, wanted: 1000 })),
      );
      expect(saved()).toMatchObject({ wanted: 1000 });
      expect(saved()!.games).toHaveLength(5);
    });
  });

  it('keeps the focus on the choice when what had it goes away', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    expect(document.activeElement).toBe(named('Ned'));
    await act(async () => named('Remove Ned')!.focus());
    await press('Remove Ned');
    expect(document.activeElement).toBe(named('Anyone'));
  });

  it('forgets a person and their games, even those still on their way', async () => {
    let answer = (_: Response) => {};
    pages = [() => new Promise((resolve) => (answer = resolve))];
    await pickNed();
    expect(saved()).toBeDefined();
    await press('Remove Ned');
    await act(async () => answer(answered(pgns(5).join(''))));
    await pass(100);
    expect(saved()).toBeUndefined();
    expect(settings().profile).toBeUndefined();
    expect(named('Ned')).toBeUndefined();

    // Added again, they start over.
    pages = [() => answered(pgns(5).join(''))];
    await search('ned');
    await press('Practise against Ned from lichess');
    await pass(100);
    expect(popover()!.textContent).toContain('5 games');
  });

  it("has Maia read a person's games, and forgets that with them", async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    const readings = () =>
      parseHabits(localStorage.getItem('remakeable/habits/lichess/ned') ?? '')?.readings;
    // Before 1.e4, which they play as White, and after it.
    expect(Object.keys(readings()!)).toHaveLength(2);
    await press('Remove Ned');
    await pass(100);
    expect(readings()).toBeUndefined();
  });

  it('keeps a popover opened by pointing while a name is typed in it', async () => {
    const trigger = host.querySelector<HTMLElement>('[aria-expanded]')!;
    const point = (type: string) =>
      act(async () => {
        trigger.dispatchEvent(new MouseEvent(type, { bubbles: type !== 'mouseenter' }));
      });
    await point('mouseenter');
    expect(popover()).not.toBeNull();
    await press('Add a player');
    await point('mouseleave');
    await pass(1000);
    expect(popover()!.querySelector('input')).not.toBeNull();
  });
});
