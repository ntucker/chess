// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { ReadableStream } from 'node:stream/web';
import { TextDecoder, TextEncoder } from 'node:util';

import {
  type Controller,
  DataProvider,
  getDefaultManagers,
  type Manager,
  type Middleware,
} from '@data-client/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import {
  playerGamesText,
  playersText,
  type PretrainedPlayer,
  pretrainedId,
} from '@/profile/pretrained';
import { game } from '@/profile/profile.fixture';
import { personGuesses } from '@/resources/guesses';
import { getPerson, PlayersSync, ProfilesSync } from '@/resources/profiles';
import { keepPlayer } from '@/resources/savedPlayers';
import { getTraining } from '@/resources/training';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { ProfileChoice } from './ProfileChoice';
import { ProfileLoader } from './ProfileLoader';

// Its font loads through Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
// Its networks are files that only Metro resolves.
const mockAsked: string[] = [];
jest.mock('@/maia/engine', () => ({
  maiaExpects: async () => ({ shares: { e2e4: 1 }, fingerprint: new Float32Array(64).fill(1) }),
  networkExpects: async ({ id, read }: { id: string; read: () => Promise<ArrayBuffer> }) => {
    mockAsked.push(`${id} ${(await read()).byteLength}`);
    return { shares: { d2d4: 1 } };
  },
}));
// The files the device keeps, in the place of the browser's caches, which jsdom lacks.
const mockFiles = new Map<string, ArrayBuffer>();
let mockFull = false;
jest.mock('@/files/savedFile', () => ({
  readSavedFile: async (name: string) => mockFiles.get(name),
  writeSavedFile: async (name: string, bytes: ArrayBuffer) => {
    if (mockFull) throw new Error('QuotaExceededError');
    mockFiles.set(name, bytes);
  },
  removeSavedFile: async (name: string) => void mockFiles.delete(name),
  savedFiles: async () => [...mockFiles.keys()],
}));
jest.mock('@/files/assetBytes', () => ({ assetBytes: async () => new ArrayBuffer(4) }));
jest.mock('@/maia/tuning/tuner', () => ({ tuneNetwork: async () => new ArrayBuffer(4) }));
jest.mock('expo-auth-session', () => ({
  ResponseType: { Code: 'code' },
  useAuthRequest: () => [null, null, async () => ({ type: 'dismiss' })],
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Every browser has them, and jsdom doesn't.
Object.assign(globalThis, { TextDecoder, TextEncoder });

const GAMES = [
  { ...game('white', 'e4', 'e5', 'Nf3'), speed: 'bullet' as const, at: 9 },
  { ...game('white', 'e4', 'c5', 'Nc3'), site: 'chess.com' as const, at: 5 },
];

const GAMES_FILE = new TextEncoder().encode(playerGamesText(GAMES));

/** A version of Ned in bullet, whose network is `version` bytes long. */
const ned = (version: number): PretrainedPlayer => ({
  name: 'Ned (bullet)',
  version,
  date: '2026-11-22',
  file: `pretrained-ned-bullet-${version}`,
  bytes: version + GAMES_FILE.length,
  games: 1000 * version,
  rating: 1900,
  accounts: [
    { site: 'lichess', name: 'Ned' },
    { site: 'chess.com', name: 'ned_k' },
  ],
});
const ID = pretrainedId(ned(1));
const ANNA: PretrainedPlayer = { ...ned(1), name: 'Anna', file: 'pretrained-anna-1' };

/** The players the site lists; none while it is down. */
let listed: readonly PretrainedPlayer[] | undefined;
/** What a file's download waits for. */
let held: Promise<void> | undefined;
/** Whether the site lacks the network of whom it lists, though not their games. */
let broken: boolean;
let asked: string[];

const realFetch = globalThis.fetch;
let root: Root | undefined;
let host: HTMLElement;
let ctrl: Controller;
beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  mockFiles.clear();
  mockAsked.length = 0;
  mockFull = false;
  listed = [ned(1), ANNA];
  held = undefined;
  broken = false;
  asked = [];
  globalThis.fetch = async (address, init) => {
    const { pathname } = new URL(String(address));
    asked.push(pathname);
    // A browser, or Android, would answer with the list it has, whose files may be gone.
    if (pathname.endsWith('index.json')) {
      expect(init).toMatchObject({ cache: 'no-cache', headers: { 'Cache-Control': 'no-cache' } });
    }
    const version = pathname.match(/^\/players\/1\/pretrained-[a-z-]+-(\d)/)?.[1];
    if (listed && pathname === '/players/1/index.json') {
      return { ok: true, text: async () => playersText(listed!) } as Response;
    }
    if (!version || !listed?.some(({ file }) => pathname.includes(file))) {
      return { ok: false, status: 404 } as Response;
    }
    if (broken && pathname.endsWith('.bin')) return { ok: false, status: 404 } as Response;
    await held;
    // One without a stream, as React Native's fetch answers, and one with.
    return (pathname.endsWith('.bin')
      ? { ok: true, arrayBuffer: async () => new ArrayBuffer(Number(version)) }
      : { ok: true, body: ReadableStream.from([GAMES_FILE]) }) as unknown as Response;
  };
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(async () => {
  await close();
  host.remove();
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

const close = async () => {
  await act(async () => root?.unmount());
  root = undefined;
};
/** Takes the store's controller. */
class TakeController implements Manager {
  middleware: Middleware = (controller) => {
    ctrl = controller;
    return (next) => next;
  };
  cleanup() {}
}
const managers = () => [
  new TakeController(),
  new ProfilesSync(),
  new PlayersSync(),
  ...getDefaultManagers(),
];
const settle = () => act(async () => new Promise((done) => setTimeout(done, 30)));
async function open() {
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <DataProvider managers={managers}>
        <SilkProvider theme={themes.dark}>
          <SettingsProvider>
            <ProfileChoice />
            <ProfileLoader />
          </SettingsProvider>
        </SilkProvider>
      </DataProvider>,
    ),
  );
  await settle();
}
const named = (name: RegExp) =>
  [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"]')].find(
    (control) => name.test(control.getAttribute('aria-label') ?? control.textContent!),
  );
const press = async (name: RegExp) => {
  await act(async () => named(name)!.click());
  await settle();
};
const settings = () => JSON.parse(localStorage.getItem('settings') ?? '{}');
/** Downloads Ned from the list that adding a player shows. */
async function download() {
  await open();
  await press(/^Add a player/);
  await press(/^Download Ned \(bullet\)/);
}

/** Holds the files asked for from now on, until the answer is called. */
function hold() {
  let release = () => {};
  held = new Promise((done) => (release = done));
  return release;
}

describe('pretrained players', () => {
  it('are listed to add, with whose endorsement they lack, and play as one once downloaded', async () => {
    await open();
    expect(asked).toEqual([]);
    await press(/^Add a player/);
    expect(named(/^Download Ned/)!.textContent).toContain('Trained on 1,000 games');
    expect(host.textContent).toContain(
      'Not endorsed by these players. For entertainment purposes only.',
    );
    await press(/^Download Ned/);
    expect(settings().profile).toEqual(ID);
    const person = await ctrl.fetch(getPerson, ID);
    expect(person.games.map(({ site, speed }) => `${site} ${speed}`)).toEqual([
      'lichess bullet',
      'chess.com blitz',
    ]);
    const { trained } = await ctrl.fetch(getTraining, ID);
    expect(trained).toMatchObject({ games: 1000, rating: 1900 });
    expect(await personGuesses(ctrl, person)(['g2g3', 'g7g6'])).toMatchObject([{ uci: 'd2d4' }]);
    expect(mockAsked).toEqual(['pretrained-ned-bullet-1 1']);
    // Nothing asks a site for games, and nobody is offered twice.
    expect(asked.every((path) => path.startsWith('/players/'))).toBe(true);
    await press(/^Add a player/);
    expect(named(/^Download Ned/)).toBeUndefined();
    expect(named(/^Download Anna/)).toBeDefined();
  });

  it('tell whose accounts they learned from, and go with their files', async () => {
    await download();
    await press(/^Ned \(bullet\)$/);
    const menu = document.querySelector('[role="dialog"]')!;
    const links = [...menu.querySelectorAll('a')].map(({ href }) => href);
    expect(links).toEqual(['https://lichess.org/@/Ned', 'https://www.chess.com/member/ned_k']);
    expect(document.activeElement).toBe(menu.querySelector('a'));
    expect(menu.textContent).toContain('Trained on 1,000 games');
    expect(menu.textContent).toContain('Version 1');
    expect(named(/^(Train|Load older|Split)/)).toBeUndefined();
    await press(/^Remove Ned/);
    expect(settings().people).toEqual([]);
    expect([...mockFiles.keys()]).toEqual([]);
    expect(Object.keys(localStorage).filter((key) => key.startsWith('player/'))).toEqual([]);
  });

  it('offer a newer version, which takes the place of the one there', async () => {
    await download();
    expect(named(/^Update$/)).toBeUndefined();
    await close();
    listed = [ned(2), ANNA];
    await open();
    expect(host.textContent).toContain('A newer Ned (bullet) is out, trained on 2,000 games.');
    await press(/^Update$/);
    expect(named(/^Update$/)).toBeUndefined();
    expect([...mockFiles.keys()].sort()).toEqual([
      'pretrained-ned-bullet-2',
      'pretrained-ned-bullet-2-games',
    ]);
    expect((await ctrl.fetch(getTraining, ID)).trained).toMatchObject({ games: 2000 });
  });

  it('keep the version there when the newer one has no room', async () => {
    await download();
    await close();
    listed = [ned(2), ANNA];
    await open();
    const full = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    await press(/^Update$/);
    full.mockRestore();
    expect(host.textContent).toContain("There's no room for it");
    expect([...mockFiles.keys()].sort()).toEqual([
      'pretrained-ned-bullet-1',
      'pretrained-ned-bullet-1-games',
    ]);
    expect((await ctrl.fetch(getTraining, ID)).trained).toMatchObject({ games: 1000 });
  });

  it('say how the download goes, and why it failed', async () => {
    const release = hold();
    await download();
    expect(named(/^Download Ned/)!.textContent).toContain('Downloading · 0%');
    mockFull = true;
    release();
    await settle();
    expect(named(/^Download Ned/)!.textContent).toContain("There's no room for it");
    expect(settings().people ?? []).toEqual([]);
    mockFull = false;
    await press(/^Download Ned/);
    expect(settings().profile).toEqual(ID);
  });

  it('join the others without playing once the learner has moved on', async () => {
    const release = hold();
    await download();
    await press(/^Stop adding/);
    release();
    await settle();
    expect(settings()).toMatchObject({ people: [ID] });
    expect(settings().profile).toBeUndefined();
  });

  it('join the others without playing once the learner types on', async () => {
    const release = hold();
    await download();
    const box = host.querySelector('input')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(box, 'Anna');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    release();
    await settle();
    expect(settings()).toMatchObject({ people: [ID] });
    expect(settings().profile).toBeUndefined();
    expect(named(/^Download Anna/)).toBeDefined();
  });

  it('leave alone whom another tab chose meanwhile', async () => {
    await download();
    await press(/^Add a player/);
    const release = hold();
    await press(/^Download Anna/);
    const theirs = JSON.stringify({ ...settings(), profile: undefined });
    localStorage.setItem('settings', theirs);
    await act(async () =>
      window.dispatchEvent(new StorageEvent('storage', { key: 'settings', newValue: theirs })),
    );
    release();
    await settle();
    expect(settings().profile).toBeUndefined();
    expect(settings().people).toHaveLength(2);
  });

  it.each(['Ned', 'Anna'])('play as the last one pressed, though %s comes first', async (first) => {
    const release = { Ned: hold(), Anna: () => {} };
    await download();
    release.Anna = hold();
    await press(/^Download Anna/);
    const order = first === 'Ned' ? [release.Ned, release.Anna] : [release.Anna, release.Ned];
    for (const next of order) {
      next();
      await settle();
      // Ned, pressed before, never takes her place meanwhile.
      expect([undefined, pretrainedId(ANNA)]).toContainEqual(settings().profile);
    }
    expect(settings().profile).toEqual(pretrainedId(ANNA));
    expect(settings().people).toHaveLength(2);
  });

  it('stay removed when a newer version comes after', async () => {
    await download();
    await close();
    listed = [ned(2), ANNA];
    await open();
    const release = hold();
    await press(/^Update$/);
    await press(/^Ned \(bullet\)$/);
    await press(/^Remove Ned/);
    release();
    await settle();
    expect([...mockFiles.keys()]).toEqual([]);
    expect(Object.keys(localStorage).filter((key) => key.startsWith('player/'))).toEqual([]);
    expect(settings().people).toEqual([]);
  });

  it('keep a later version that another tab brought meanwhile', async () => {
    await download();
    await close();
    listed = [ned(2), ANNA];
    await open();
    const release = hold();
    await press(/^Update$/);
    await keepPlayer(
      ned(3),
      { network: new ArrayBuffer(3), games: GAMES_FILE.slice().buffer },
      ned(1),
    );
    release();
    await settle();
    expect([...mockFiles.keys()].sort()).toEqual([
      'pretrained-ned-bullet-3',
      'pretrained-ned-bullet-3-games',
    ]);
  });

  it('come in the new version when pressed again after the old one went', async () => {
    await open();
    await press(/^Add a player/);
    listed = [ned(2), ANNA];
    await press(/^Download Ned/);
    expect(named(/^Download Ned/)!.textContent).toContain('The download failed');
    await press(/^Download Ned/);
    expect((await ctrl.fetch(getTraining, ID)).trained).toMatchObject({ games: 2000 });
  });

  it('say so when one file fails while the other is on its way', async () => {
    const release = hold();
    broken = true;
    await download();
    release();
    await settle();
    expect(named(/^Download Ned/)!.textContent).toContain('The download failed');
    broken = false;
    await press(/^Download Ned/);
    expect(settings().profile).toEqual(ID);
  });

  it('stay listed when the site is out of reach once one is pressed', async () => {
    await open();
    await press(/^Add a player/);
    listed = undefined;
    await press(/^Download Ned/);
    expect(named(/^Download Ned/)!.textContent).toContain('The download failed');
    expect(named(/^Download Anna/)).toBeDefined();
  });

  it('can be downloaded again once the browser cleared their files', async () => {
    await download();
    await close();
    mockFiles.clear();
    await open();
    expect(host.textContent).toContain('Ned (bullet) is no longer on this device.');
    await press(/^Download again$/);
    expect(host.textContent).not.toContain('no longer on this device');
    expect((await ctrl.fetch(getTraining, ID)).trained).toBeDefined();
  });

  it('can be downloaded again from a list that only has an older version', async () => {
    listed = [ned(2), ANNA];
    await download();
    await close();
    mockFiles.clear();
    listed = [ned(1), ANNA];
    await open();
    const release = hold();
    await press(/^Download again$/);
    listed = [ned(2), ANNA];
    release();
    await settle();
    expect(host.textContent).toContain('The download failed');
    await press(/^Download again$/);
    expect((await ctrl.fetch(getTraining, ID)).trained).toBeDefined();
  });

  it('can be asked for again when the list does not load', async () => {
    const players = listed;
    listed = undefined;
    await open();
    await press(/^Add a player/);
    expect(host.textContent).toContain("The players to download didn't load.");
    listed = players;
    await press(/^Try again/);
    expect(named(/^Download Ned/)).toBeDefined();
  });

  it('come and go with another tab', async () => {
    await download();
    const key = Object.keys(localStorage).find((name) => name.startsWith('player/'))!;
    localStorage.removeItem(key);
    mockFiles.clear();
    await act(async () =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: null })),
    );
    await settle();
    expect(host.textContent).toContain('no longer on this device');
  });
});
