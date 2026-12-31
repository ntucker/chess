// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { DataProvider, getDefaultManagers } from '@data-client/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { OpponentPicker } from '@/components/OpponentPicker';
import { SETTLE_MS } from '@/components/sites/NameInput';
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
// The files the device keeps, in the place of the browser's caches, which jsdom lacks.
const mockFiles = new Map<string, ArrayBuffer>();
/** What listing them waits for. */
let mockFilesListed: Promise<void> | undefined;
jest.mock('@/files/savedFile', () => ({
  readSavedFile: async (name: string) => mockFiles.get(name),
  writeSavedFile: async (name: string, bytes: ArrayBuffer) => void mockFiles.set(name, bytes),
  removeSavedFile: async (name: string) => void mockFiles.delete(name),
  savedFiles: async () => {
    await mockFilesListed;
    return [...mockFiles.keys()];
  },
}));
jest.mock('@/files/assetBytes', () => ({ assetBytes: async () => new ArrayBuffer(4) }));
/** A training goes on until it is stopped. */
jest.mock('@/maia/tuning/tuner', () => ({
  tuneNetwork: (_request: unknown, _progress: unknown, signal: AbortSignal) =>
    new Promise((_, fail) => signal.addEventListener('abort', () => fail(new Error('Stopped')))),
}));
// The search offers signing in to lichess, whose request needs the browser's crypto (Followed.web.test.tsx).
jest.mock('expo-auth-session', () => ({
  ResponseType: { Code: 'code' },
  useAuthRequest: () => [null, null, async () => ({ type: 'dismiss' })],
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Ned's games, newest first: `count`, a second apart, alternately as White and Black, rated 1437 at 3+2 unless said. */
const pgns = (count: number, pace = '180+2', rating = 1437) =>
  Array.from({ length: count }, (_, n) => {
    const time = new Date((1700000000 - n) * 1000).toISOString();
    const [mine, other] = n % 2 ? ['Black', 'White'] : ['White', 'Black'];
    return `[Event "Rated"]\n[${mine} "Ned"]\n[${other} "Anna"]\n[${mine}Elo "${rating}"]\n[UTCDate "${time.slice(0, 10).replaceAll('-', '.')}"]\n[UTCTime "${time.slice(11, 19)}"]\n[TimeControl "${pace}"]\n\n1. e4 e5 *\n\n`;
  });

/** What fetching gives; jsdom has no Response of its own. */
const answered = (body: string, status = 200) =>
  ({ ok: status < 400, status, text: async () => body }) as Response;

const managers = () => [new ProfilesSync(), ...getDefaultManagers()];

let root: Root | undefined;
let host: HTMLElement;
/** What each page of games asked of lichess answers, in order: the next, until released, waits. */
let pages: (() => Response | Promise<Response>)[] = [];

/** The games of the only month of chess.com's Ned, whom it has only in a test that sets them. */
let chesscom: string[] | undefined;
const MONTH = 'https://api.chess.com/pub/player/ned/games/2023/11';

const realFetch = globalThis.fetch;
beforeEach(async () => {
  jest.useFakeTimers();
  // React reports each lookup that fails, as chess.com's does here.
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  pages = [];
  chesscom = undefined;
  globalThis.fetch = async (address: RequestInfo | URL) => {
    const url = new URL(String(address));
    if (url.host !== 'lichess.org') {
      if (!chesscom) return answered('', 404);
      const games = chesscom.map((pgn) => ({ pgn })).reverse();
      return answered(
        JSON.stringify(url.href.endsWith('/archives') ? { archives: [MONTH] } : { games }),
      );
    }
    // Import's list, which the search reads.
    if (!url.searchParams.has('perfType')) return answered(pgns(20).join(''));
    return pages.shift()!();
  };
  mockFiles.clear();
  mockFilesListed = undefined;
  host = document.createElement('div');
  document.body.append(host);
  await open();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  host.remove();
  globalThis.fetch = realFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Opens the app, with what is saved. */
async function open() {
  root = createRoot(host);
  await draw();
}

/** Draws the app, the strength after words for the person's own rating or not (`rated`). */
const draw = (rated = true) =>
  act(async () =>
    root!.render(
      <DataProvider managers={managers}>
        <SilkProvider theme={themes.dark}>
          <SettingsProvider>
            <OpponentPicker rated={rated} />
            <ProfileLoader />
          </SettingsProvider>
        </SilkProvider>
      </DataProvider>,
    ),
  );

const popover = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Opponent"]');
/** The menu of whoever is chosen. */
const menu = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label$="\'s games"]');
const named = (name: string | RegExp) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      'button, [role="button"], [role="radio"], [role="option"]',
    ),
  ].find((control) => {
    const label = control.getAttribute('aria-label') ?? control.textContent!;
    return typeof name === 'string' ? label === name : name.test(label);
  });
const press = (name: string | RegExp) => act(async () => named(name)!.click());
const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));
const settings = () => JSON.parse(localStorage.getItem('settings') ?? '{}');
const saved = (site = 'lichess') => parseProfile(localStorage.getItem(`games/${site}/ned`) ?? '');

/** Has another tab save `text` as Ned's games on `site`. */
async function savedElsewhere(text: string, site = 'lichess') {
  const key = `games/${site}/ned`;
  localStorage.setItem(key, text);
  await act(async () => window.dispatchEvent(new StorageEvent('storage', { key, newValue: text })));
}

/** Types a name into the search and waits for the sites. */
async function search(name: string, wait = 1000) {
  await press('Add a player');
  const box = document.querySelector<HTMLInputElement>('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, name);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await pass(wait);
}
/** A time format in the menu, which says how many games are at it. */
const pace = (name: string) => named(new RegExp(`^${name}, \\d+ games?$`));
/** Opens the menu of Ned, already chosen, or closes it. */
const pressNed = () => press(/^Ned(, loading games)?$/);
/** Opens the opponent's popover and picks Ned from lichess. */
async function pickNed() {
  await act(async () => host.querySelector<HTMLElement>('[aria-expanded]')!.click());
  await search('ned');
  await press('Practise against Ned from lichess');
  await pass(100);
}

describe('ProfileChoice', () => {
  it('names the button that adds a player until there is one', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await act(async () => host.querySelector<HTMLElement>('[aria-expanded]')!.click());
    expect(named('Add a player')!.textContent).toBe('Add a player');
    await press('Add a player');
    await press('Stop adding a player');
    await search('ned');
    await press('Practise against Ned from lichess');
    await pass(100);
    expect(named('Add a player')!.textContent).toBe('');
  });

  it('finds a name on each site, and plays as the one picked, near their rating', async () => {
    pages = [() => answered(pgns(100).join('')), () => answered(pgns(130).slice(99).join(''))];
    await act(async () => host.querySelector<HTMLElement>('[aria-expanded]')!.click());
    await search('ned');
    expect(popover()!.textContent).toContain('No chess.com player by that name.');
    await press('Practise against Ned from lichess');
    expect(settings()).toMatchObject({ profile: { site: 'lichess', name: 'Ned' }, opponent: 1500 });
    await pass(100);
    // What is known of them waits for a press on their name.
    expect(menu()).toBeNull();
    await pressNed();
    // Both pages, whose edge repeats a game.
    expect(menu()!.textContent).toContain('1437 · 130 games');
    expect(menu()!.textContent).toContain('65 as White and 65 as Black: 130 blitz.');
    expect(popover()!.textContent).toContain('past their games');
    expect(saved()!.games).toHaveLength(130);
    expect(named('Load older games')!.getAttribute('aria-disabled')).toBe('true');

    await press('Anyone');
    expect(settings().profile).toBeUndefined();
    expect(menu()).toBeNull();
    expect(popover()!.textContent).not.toContain('past their games');
    await pressNed();
    // One press chooses them, the next opens the menu.
    expect(menu()).toBeNull();
    expect(settings().profile).toEqual({ site: 'lichess', name: 'Ned' });
  });

  it('leaves the menu closed for someone whom another tab chooses again', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    await pressNed();
    const chooseElsewhere = (profile: object | undefined) => {
      const newValue = JSON.stringify({ ...settings(), profile });
      localStorage.setItem('settings', newValue);
      return act(async () =>
        window.dispatchEvent(new StorageEvent('storage', { key: 'settings', newValue })),
      );
    };
    const ned = settings().profile;
    await chooseElsewhere(undefined);
    expect(menu()).toBeNull();
    await chooseElsewhere(ned);
    expect(named('Ned')!.getAttribute('aria-checked')).toBe('true');
    expect(menu()).toBeNull();
  });

  it('counts the games at one pace alone, until all count again', async () => {
    const older = pgns(5, '600+0', 1520).slice(2);
    pages = [() => answered([...pgns(2), ...older].join(''))];
    await pickNed();
    await pressNed();
    expect(menu()!.textContent).toContain('1437 · 5 games');
    expect(pace('All')!.getAttribute('aria-checked')).toBe('true');
    expect(pace('Classical')!.getAttribute('aria-disabled')).toBe('true');

    await press(/^Rapid, /);
    expect(pace('Rapid')!.getAttribute('aria-checked')).toBe('true');
    expect(settings().people[0].speed).toBe('rapid');
    expect(menu()!.textContent).toContain('1520 · 3 games');
    expect(menu()!.textContent).toContain(
      'Their latest rapid rating here is 1520. 2 as White and 1 as Black.',
    );
    // The arrow keys choose too, past a format with no games, and are taken from the board.
    for (const [key, next] of [
      ['ArrowRight', 'All'],
      ['ArrowLeft', 'Rapid'],
      ['Home', 'All'],
      ['End', 'Rapid'],
    ]) {
      const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      await act(async () => pace(next === 'All' ? 'Rapid' : 'All')!.focus());
      await act(async () => document.activeElement!.dispatchEvent(down));
      expect(document.activeElement).toBe(pace(next));
      expect(pace(next)!.getAttribute('aria-checked')).toBe('true');
      expect(down.defaultPrevented).toBe(true);
    }
    // So they do from the tooltip of a format that can't be chosen, on from the one that is.
    await act(async () => pace('Classical')!.parentElement!.focus());
    expect(document.activeElement).toBe(pace('Classical')!.parentElement);
    const left = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      bubbles: true,
      cancelable: true,
    });
    await act(async () => document.activeElement!.dispatchEvent(left));
    expect(left.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(pace('Blitz'));
    await press(/^Rapid, /);
    // Whoever else is played plays by all of theirs.
    await press('Anyone');
    expect(pace('Rapid')).toBeUndefined();
    await press('Ned');
    await press('Ned, rapid games only');
    await press(/^All, /);
    expect(settings().people[0].speed).toBeUndefined();
    expect(menu()!.textContent).toContain('1437 · 5 games');
  });

  it('keeps a strength of theirs, near their rating until another is set, beside the one for anyone', async () => {
    pages = [() => answered(pgns(5).join(''))];
    const strength = () =>
      popover()!.querySelector('[role="slider"]')!.getAttribute('aria-valuetext');
    await pickNed();
    expect(strength()).toBe('1400');
    expect(popover()!.textContent).toContain('Maia 1400');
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

  it('shows their rating in place of the slider while a network trained on them plays', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    const slider = () => popover()!.querySelector('[role="slider"]');
    const trigger = () => host.querySelector<HTMLElement>('[aria-expanded]')!;
    // A step set before the training, which must not show or play beside it.
    await act(async () =>
      slider()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })),
    );
    expect(trigger().textContent).toBe('Full Stockfish');

    await act(async () => root!.unmount());
    const ned = { site: 'lichess', name: 'Ned', since: 1, until: 1700000000 };
    const trained = { network: 'trained-1', version: 2, rating: 1400, games: 60, accounts: [ned] };
    localStorage.setItem('training/trained-1', JSON.stringify(trained));
    mockFiles.set('trained-1', new ArrayBuffer(4));
    // Until the device has said whether one is trained on Ned, the step can't be changed unseen.
    let listed = () => {};
    mockFilesListed = new Promise((resolve) => (listed = resolve));
    await open();
    await act(async () => trigger().click());
    expect(document.activeElement).toBe(named('Ned'));
    await act(async () =>
      slider()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })),
    );
    expect(slider()!.getAttribute('aria-valuetext')).toMatch(/^Full Stockfish/);
    await act(async () => trigger().click());
    listed();
    await pass(100);
    expect(trigger().textContent).toBe('1437');
    expect(trigger().getAttribute('aria-label')).toBe('Rated 1437, opponent strength');
    // Where the network doesn't guess, the level it started from plays.
    await draw(false);
    expect(trigger().getAttribute('aria-label')).toBe('Plays like a 1400, opponent strength');
    await draw();
    await act(async () => trigger().click());
    expect(slider()).toBeNull();
    expect(popover()!.textContent).toContain('Rated 1437Trained on 60 games');
    // Focus still goes into the popover, for the keyboard.
    expect(document.activeElement).toBe(named('Ned'));

    // The slider is there for anyone else, and for Ned again, at the step set before, once it is forgotten.
    await press('Anyone');
    expect(slider()!.getAttribute('aria-valuetext')).toMatch(/^1500/);
    await press('Ned');
    expect(slider()).toBeNull();
    await pressNed();
    await press('Forget the training');
    await pass(100);
    expect(slider()!.getAttribute('aria-valuetext')).toMatch(/^Full Stockfish/);
  });

  it('says why loading stopped, and goes on from there', async () => {
    pages = [
      () => answered(pgns(100).join('')),
      () => answered('', 429),
      () => answered(pgns(130).slice(99).join('')),
    ];
    await pickNed();
    await pressNed();
    expect(menu()!.textContent).toContain('100 games');
    expect(popover()!.textContent).toContain('lichess asked to wait a minute.');
    // Nothing is on its way, so nothing says so.
    expect(named('Ned, loading games')).toBeUndefined();
    await press('Try again');
    await pass(100);
    expect(menu()!.textContent).toContain('130 games');
    expect(popover()!.textContent).not.toContain('lichess asked');
  });

  it('asks again by itself a minute after a page failed', async () => {
    pages = [() => answered('', 429), () => answered(pgns(5).join(''))];
    await pickNed();
    await pressNed();
    await pass(50_000);
    expect(menu()!.textContent).toContain('0 games');
    await pass(15_000);
    expect(menu()!.textContent).toContain('5 games');
  });

  it('shows the games another tab loaded', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    await pressNed();
    const ned = saved()!;
    const older = ned.games.map((game) => ({ ...game, at: game.at - 100 }));
    await savedElsewhere(profileText({ ...ned, games: [...ned.games, ...older] }));
    expect(menu()!.textContent).toContain('10 games');
  });

  it('takes off the device, at its start, the games of whoever nothing names any more', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    await act(async () => root!.unmount());
    const olga = (site: 'lichess' | 'chess.com') => ({ ...saved()!, site, name: 'Olga' });
    localStorage.setItem('games/lichess/olga', profileText(olga('lichess')));
    localStorage.setItem('games/chess.com/olga', profileText(olga('chess.com')));
    // As an earlier version of the app kept them.
    localStorage.setItem('profile/lichess/anna', profileText({ ...saved()!, name: 'Anna' }));
    const mine = [{ site: 'chess.com', name: 'Olga' }];
    localStorage.setItem('settings', JSON.stringify({ ...settings(), mine }));
    await open();
    await pass(100);
    const kept = Object.keys(localStorage).filter((key) => /^(games|profile)\//.test(key));
    expect(kept.sort()).toEqual(['games/chess.com/olga', 'games/lichess/ned']);
    expect(saved()!.games).toHaveLength(5);
  });

  describe('beside another tab', () => {
    const KEY = 'games/lichess/ned';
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

    it('counts the first page of one account that comes while another joins', async () => {
      let answer = (_: Response) => {};
      pages = [() => new Promise((resolve) => (answer = resolve))];
      chesscom = pgns(8);
      await pickNed();
      await pressNed();
      await press("Add Ned's chess.com account");
      await pass(1000);
      let done = () => {};
      const change = 'profile/ change';
      void request(change, () => new Promise<void>((resolve) => (done = resolve)));
      await press('Count as Ned: Ned from chess.com');
      await act(async () => answer(answered(pgns(5).join(''))));
      await pass(100);
      await act(async () => done());
      await pass(100);
      await pressNed();
      expect(menu()!.textContent).toContain('1437 · 5 games');
      expect(menu()!.textContent).toContain('1437 · 8 games');
    });

    it('counts the games the other brings one account while another joins', async () => {
      pages = [() => answered(pgns(5).join(''))];
      chesscom = pgns(8);
      await pickNed();
      await pressNed();
      await press("Add Ned's chess.com account");
      await pass(1000);
      let done = () => {};
      const change = 'profile/ change';
      void request(change, () => new Promise<void>((resolve) => (done = resolve)));
      await press('Count as Ned: Ned from chess.com');
      await pass(100);
      const ned = saved()!;
      const older = ned.games.map((game) => ({ ...game, at: game.at - 100 }));
      await savedElsewhere(profileText({ ...ned, games: [...ned.games, ...older] }));
      await act(async () => done());
      await pass(100);
      await pressNed();
      expect(menu()!.textContent).toContain('1437 · 10 games');
      expect(menu()!.textContent).toContain('1437 · 8 games');
    });
  });

  it("counts a person's games on both sites, loading each site's, until split or removed", async () => {
    pages = [() => answered(pgns(5).join(''))];
    chesscom = pgns(8, '600');
    await pickNed();
    await pressNed();
    await press("Add Ned's chess.com account");
    expect(popover()!.textContent).toContain("Ned's chess.com account");
    // The button pressed is gone, and a phone's keyboard stays away.
    expect(document.activeElement).toBe(named('Ned'));
    // The same name first, on the site they have none on yet.
    expect(document.querySelector('input')!.value).toBe('Ned');
    await pass(1000);
    expect(named(/from lichess/)).toBeUndefined();
    await press('Count as Ned: Ned from chess.com');
    await pass(100);
    const lichess = { site: 'lichess', name: 'Ned' };
    const other = { site: 'chess.com', name: 'Ned' };
    expect(settings().people).toEqual([{ ...lichess, also: [other], level: 1400 }]);
    expect(settings().profile).toEqual(lichess);
    await pressNed();
    expect(menu()!.textContent).toContain('1437 · 5 games');
    expect(menu()!.textContent).toContain('1437 · 8 games');
    expect(menu()!.textContent).toMatch(
      /Ned on chess\.com\..* 4 as White and 4 as Black: 8 rapid\./,
    );
    expect(saved('chess.com')!.games).toHaveLength(8);

    await press("Split Ned's accounts");
    expect(menu()).toBeNull();
    // Two of one name now, told apart by their sites.
    expect(document.activeElement).toBe(named('Ned, lichess'));
    expect(settings().people).toEqual([
      { ...lichess, level: 1400 },
      // Near its own rating, which chess.com counts lower.
      { ...other, level: 1600 },
    ]);
    await press('Ned, lichess');
    expect(menu()!.textContent).toContain('1437 · 5 games');
    expect(menu()!.textContent).not.toContain('8 games');

    await press("Add Ned's chess.com account");
    await pass(1000);
    await press('Count as Ned: Ned from chess.com');
    await pass(100);
    expect(settings().people).toHaveLength(1);
    await pressNed();
    expect(menu()!.textContent).toContain('8 games');
    await press('Remove Ned');
    await pass(100);
    expect(settings().people).toEqual([]);
    expect([saved(), saved('chess.com')]).toEqual([undefined, undefined]);
  });

  it('takes in the games on their way as another account joins', async () => {
    let answer = (_: Response) => {};
    pages = [() => new Promise((resolve) => (answer = resolve))];
    chesscom = pgns(8);
    await pickNed();
    await pressNed();
    await press("Add Ned's chess.com account");
    await pass(1000);
    await press('Count as Ned: Ned from chess.com');
    await pass(100);
    await pressNed();
    expect(menu()!.textContent).toContain('8 games');
    await act(async () => answer(answered(pgns(5).join(''))));
    await pass(100);
    expect(menu()!.textContent).toContain('1437 · 5 games');
  });

  it("says why one site's games stopped, and plays from the other's", async () => {
    pages = [() => answered('', 429)];
    chesscom = pgns(8);
    await pickNed();
    await pressNed();
    await press("Add Ned's chess.com account");
    await pass(1000);
    await press('Count as Ned: Ned from chess.com');
    await pass(100);
    expect(popover()!.textContent).toContain('lichess asked to wait a minute.');
    await pressNed();
    expect(menu()!.textContent).toContain('8 games');
    // The site that answers can go on.
    const theirs = profileText({ ...saved('chess.com')!, complete: false, wanted: 8 });
    await savedElsewhere(theirs, 'chess.com');
    expect(named('Load older games')!.getAttribute('aria-disabled')).not.toBe('true');
    // How that goes shows under the names, which the menu would cover.
    await press('Load older games');
    expect(menu()).toBeNull();
    await pressNed();
    expect(named('Load older games')!.getAttribute('aria-disabled')).toBe('true');
    expect(menu()!.textContent).toContain('Waits for the games already asked for.');
  });

  it('keeps the focus on the choice when what had it goes away', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    expect(document.activeElement).toBe(named('Ned'));
    await pressNed();
    await act(async () => named('Remove Ned')!.focus());
    await press('Remove Ned');
    expect(document.activeElement).toBe(named('Anyone'));
  });

  it('hands the focus back from either end of their menu, which it closes', async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    for (const end of [0, 1]) {
      await pressNed();
      expect(document.activeElement).toBe(pace('All'));
      const ends = menu()!.querySelectorAll<HTMLElement>('[aria-hidden="true"][tabindex="0"]');
      expect(ends).toHaveLength(2);
      await act(async () => ends[end].focus());
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(named('Ned'));
    }
  });

  it('forgets a person and their games, even those still on their way', async () => {
    let answer = (_: Response) => {};
    pages = [() => new Promise((resolve) => (answer = resolve))];
    await pickNed();
    expect(saved()).toBeDefined();
    await pressNed();
    await press('Remove Ned');
    await act(async () => answer(answered(pgns(5).join(''))));
    await pass(100);
    expect(saved()).toBeUndefined();
    expect(settings().profile).toBeUndefined();
    expect(named('Ned')).toBeUndefined();

    // Added again, they start over, and say so, though a page answered not a second before.
    const loading = () => named('Ned, loading games');
    for (const count of [5, 4]) {
      pages = [() => new Promise((resolve) => (answer = resolve))];
      await search('ned', SETTLE_MS);
      await press('Practise against Ned from lichess');
      await pass(100);
      expect(loading()).toBeDefined();
      await act(async () => answer(answered(pgns(count).join(''))));
      await pass(100);
      expect(loading()).toBeUndefined();
      await pressNed();
      expect(menu()!.textContent).toContain(`${count} games`);
      await press('Remove Ned');
    }
  });

  it("has Maia read a person's games, and forgets that with them", async () => {
    pages = [() => answered(pgns(5).join(''))];
    await pickNed();
    const readings = () =>
      parseHabits(localStorage.getItem('remakeable/habits/lichess/ned') ?? '')?.readings;
    // Before 1.e4, which they play as White, and after it.
    expect(Object.keys(readings()!)).toHaveLength(2);
    await pressNed();
    await press('Remove Ned');
    await pass(100);
    expect(readings()).toBeUndefined();
  });

  it('still stops a training once whoever it is on is removed, whose games the learner keeps as their own', async () => {
    await act(async () => root!.unmount());
    localStorage.setItem('settings', JSON.stringify({ mine: [{ site: 'lichess', name: 'Ned' }] }));
    await open();
    pages = [() => answered(pgns(60).join(''))];
    await pickNed();
    await pressNed();
    await press('Train on Ned');
    await pass(100);
    // It shows under the names, which the menu would cover.
    expect(menu()).toBeNull();
    expect(popover()!.textContent).toContain('Training on Ned');
    await pressNed();
    await press('Remove Ned');
    await pass(100);
    expect(named('Ned')).toBeUndefined();
    expect(popover()!.textContent).toContain('Training on Ned');

    await press('Stop the training');
    await pass(100);
    expect(popover()!.textContent).not.toContain('Training on Ned');
    expect(saved()!.games).toHaveLength(60);
    expect(mockFiles.size).toBe(0);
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
