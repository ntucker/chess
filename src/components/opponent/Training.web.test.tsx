// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { DataProvider, getDefaultManagers, useController } from '@data-client/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { uciLine } from '@/lesson/lesson.fixture';
import type { TunerRequest } from '@/maia/tuning/tuner.worker';
import { GUESSED_PLIES } from '@/profile/habits';
import { accountsOf, type PersonId } from '@/profile/person';
import {
  GAMES_STEP,
  newProfile,
  type SiteAccount,
  profileStorageKey,
  profileText,
} from '@/profile/profile';
import { game } from '@/profile/profile.fixture';
import { personGuesses, useGuesses } from '@/resources/guesses';
import { forgetAccount, ProfilesSync, usePerson } from '@/resources/profiles';
import { forgetTraining, TrainingSync } from '@/resources/training';
import { themes } from '@/theme/theme';

import { TrainedOn, TrainingActions, TrainingProgress } from './Training';

// Its font loads through Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));

/** The files the device keeps, in the place of the browser's caches, which jsdom lacks. */
const mockFiles = new Map<string, ArrayBuffer>();
let mockHasRoom = true;
/** What a write waits for before it is done. */
let mockWriting = Promise.resolve();
/** What a read waits for once it has the file. */
let mockReading = Promise.resolve();
/** What the next listing of the files waits for, once it has them. */
let mockListing: Promise<void> | undefined;
let mockRemoves = true;
jest.mock('@/files/savedFile', () => ({
  readSavedFile: async (name: string) => {
    const file = mockFiles.get(name);
    await mockReading;
    return file;
  },
  writeSavedFile: async (name: string, bytes: ArrayBuffer) => {
    if (!mockHasRoom) throw new Error('Quota exceeded');
    await mockWriting;
    mockFiles.set(name, bytes);
  },
  removeSavedFile: async (name: string) => {
    if (!mockRemoves) throw new Error('In use');
    mockFiles.delete(name);
  },
  savedFiles: async () => {
    const listing = mockListing;
    mockListing = undefined;
    const files = [...mockFiles.keys()];
    await listing;
    return files;
  },
}));

/** A network's file for the test, and the letters it is made of: jsdom has no TextEncoder. */
const bytes = (of: string) => Uint8Array.from(of, (letter) => letter.charCodeAt(0)).buffer;
const text = (file: ArrayBuffer) => String.fromCharCode(...new Uint8Array(file));
const mockMaia = bytes('Maia');
jest.mock('@/files/assetBytes', () => ({
  assetBytes: async () => {
    await mockReading;
    return mockMaia;
  },
}));

/** No newer build has replaced the page, unless a test says so: finding out needs what jsdom lacks. */
let mockIsReplaced = false;
jest.mock('@/files/newVersion', () => {
  const real = jest.requireActual<typeof import('@/files/newVersion')>('@/files/newVersion');
  return {
    ...real,
    explainLoadFailure: async (error: unknown) =>
      mockIsReplaced ? new real.NewVersionError({ cause: error }) : error,
  };
});

/** The tunings asked for, each going until the test ends it. */
interface Tuning {
  readonly request: TunerRequest;
  readonly progress: (done: number) => void;
  readonly end: (network: ArrayBuffer) => void;
  readonly fail: (error: Error) => void;
}
const mockTunings: Tuning[] = [];
jest.mock('@/maia/tuning/tuner', () => ({
  tuneNetwork: (request: TunerRequest, progress: Tuning['progress'], signal: AbortSignal) =>
    new Promise<ArrayBuffer>((end, fail) => {
      mockTunings.push({ request, progress, end, fail });
      signal.addEventListener('abort', () => fail(new Error('Stopped')));
    }),
}));

/** Maia expects 1.e4 of anyone, a trained network 1.g4. */
jest.mock('@/maia/engine', () => ({
  maiaExpects: async () => ({ shares: { e2e4: 1 }, fingerprint: new Float32Array(64).fill(1) }),
  networkExpects: async ({ read }: { read: () => Promise<ArrayBuffer> }) => {
    await read();
    return { shares: { g2g4: 0.9, e2e4: 0.05, d2d4: 0.05 } };
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NED: SiteAccount = { site: 'lichess', name: 'Ned' };
const NED_K: SiteAccount = { site: 'chess.com', name: 'ned_k' };
const JOINED: PersonId = { ...NED, also: [NED_K] };

/** Saves `count` games of `id`, the newest started at `newest`, with none left to load. */
function keepGames(id: SiteAccount, count: number, newest: number) {
  const games = Array.from({ length: count }, (_, i) => ({
    ...game('white', 'g4', 'd5'),
    site: id.site,
    at: newest - i,
  }));
  const profile = { ...newProfile(id), games, complete: true, wanted: GAMES_STEP };
  localStorage.setItem(profileStorageKey(id), profileText(profile));
}

let root: Root;
let host: HTMLElement;
/** The store each visit had, the latest last. */
const controllers: ReturnType<typeof useController>[] = [];
const ctrl = () => controllers.at(-1)!;

/** A line none of their games has, and what a list there guessed on each render; the latest last. */
const LINE = uciLine('e4', 'e5');
const listed: ReturnType<typeof useGuesses>[] = [];
const closeMenu = jest.fn();

function Panel({ id }: { readonly id: PersonId }) {
  controllers.push(useController());
  const person = usePerson(id);
  listed.push(useGuesses(person, LINE, true));
  return person ? (
    <>
      <TrainedOn person={person} />
      <TrainingActions person={person} onClose={closeMenu} />
      <TrainingProgress person={person} />
    </>
  ) : null;
}

const managers = () => [new ProfilesSync(), new TrainingSync(), ...getDefaultManagers()];
const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

/** Shows what is trained on `id`, in the visit there is. */
async function show(id: PersonId) {
  await act(async () =>
    root.render(
      <DataProvider managers={managers}>
        <SilkProvider theme={themes.dark}>
          <Panel id={id} />
        </SilkProvider>
      </DataProvider>,
    ),
  );
  await settled();
}

/** The next visit, whose store is empty. */
async function reopen(id: PersonId) {
  await act(async () => root.unmount());
  root = createRoot(host);
  await show(id);
}

const button = (name: string) =>
  [...host.querySelectorAll<HTMLElement>('button, [role="button"]')].find((control) =>
    (control.getAttribute('aria-label') ?? control.textContent!).includes(name),
  );
async function press(name: string) {
  await act(async () => button(name)!.click());
  await settled();
}
const isDisabled = (name: string) =>
  button(name)!.getAttribute('aria-disabled') === 'true' || button(name)!.hasAttribute('disabled');

async function forget(id: PersonId) {
  await act(async () => accountsOf(id).forEach((account) => void forgetAccount(ctrl(), account)));
  await settled();
}

/** Ends the training there is with `network`. */
async function finish(network: string) {
  mockTunings.at(-1)!.end(bytes(network));
  await settled();
}

beforeEach(() => {
  localStorage.clear();
  mockFiles.clear();
  mockTunings.length = 0;
  mockIsReplaced = false;
  mockHasRoom = true;
  mockWriting = Promise.resolve();
  mockReading = Promise.resolve();
  mockListing = undefined;
  mockRemoves = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  jest.restoreAllMocks();
});

describe('Training', () => {
  it('trains on their games at a press, and guesses by that from then on', async () => {
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    // The newest 500 count twice.
    expect(mockTunings[0].request.games).toHaveLength(120);
    expect(text(mockTunings[0].request.network)).toBe('Maia');
    await act(async () => mockTunings[0].progress(0.426));
    expect(host.textContent).toContain('Training on Ned · 42%');
    await finish('Ned');
    expect(host.textContent).toContain('Trained on 60 games');
    // Nothing new to learn.
    expect(isDisabled('Further tune')).toBe(true);

    await reopen(NED);
    expect(host.textContent).toContain('Trained on 60 games');
    const person = { ...NED, games: [], complete: true };
    const guesses = personGuesses(ctrl(), person)(LINE);
    await settled();
    expect(await guesses).toEqual([{ uci: 'g2g4', share: 0.9 }]);
    // The move list too, beside what Maia expects of their level.
    expect(listed.at(-1)).toMatchObject({ trainedOn: 60 });
    expect(listed.at(-1)!.guesses.slice(0, 2)).toEqual([
      { uci: 'g2g4', share: 0.9, level: 0 },
      { uci: 'e2e4', share: 0.05, level: 1 },
    ]);

    // Late in the game too, but not by a network that learned only openings.
    const late = Array.from({ length: GUESSED_PLIES / 4 }, () =>
      uciLine('Nf3', 'Nf6', 'Ng1', 'Ng8'),
    ).flat();
    const guessLate = async () => {
      const lateGuesses = personGuesses(ctrl(), person)(late);
      await settled();
      return lateGuesses;
    };
    expect(await guessLate()).toEqual([{ uci: 'g2g4', share: 0.9 }]);
    const key = Object.keys(localStorage).find((name) => name.includes('training/'))!;
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage[key]), version: 2 }));
    await reopen(NED);
    expect(await guessLate()).toEqual([]);
  });

  it('tunes further on new games too, only at a press', async () => {
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');

    keepGames(NED, 62, 1002);
    await reopen(NED);
    expect(button('Further tune')!.textContent).toContain('2 new games');
    expect(mockTunings).toHaveLength(1);
    await press('Further tune');
    expect(text(mockTunings[1].request.network)).toBe('Maia');
    expect(mockTunings[1].request.games).toHaveLength(124);
    await finish('Ned, further');
    expect(host.textContent).toContain('Trained on 62 games');
    // The one before is gone.
    expect([...mockFiles.values()].map(text)).toEqual(['Ned, further']);
  });

  it('keeps nothing of a training stopped, or that fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await press('Stop the training');
    expect(host.textContent).not.toContain('failed');
    await press('Train on ');
    mockTunings[1].fail(new Error('Out of memory'));
    await settled();
    expect(host.textContent).toContain('The training failed.');
    expect(isDisabled('Train on ')).toBe(false);
    expect(mockFiles.size).toBe(0);
  });

  it('keeps nothing of a training stopped while it is saved', async () => {
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    let written = () => {};
    mockWriting = new Promise((resolve) => (written = resolve));
    await finish('Ned');
    await press('Stop the training');
    written();
    await settled();
    expect(host.textContent).not.toContain('Trained on');
    expect(mockFiles.size).toBe(0);
  });

  it.each([
    ['its file', () => void (mockHasRoom = false)],
    [
      'what is known of it',
      () => {
        const { setItem } = Storage.prototype;
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
          this: Storage,
          key,
          text,
        ) {
          if (key.startsWith('training')) throw new Error('Quota exceeded');
          setItem.call(this, key, text);
        });
      },
    ],
  ])('says that the device has no room for %s before it trains, not after', async (_, fill) => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    fill();
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    expect(mockTunings).toHaveLength(0);
    expect(host.textContent).toContain('no room');
    expect(mockFiles.size).toBe(0);
  });

  it('forgets a training at a press', async () => {
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');
    closeMenu.mockClear();
    await press('Forget the training');
    // The button goes with the training: the menu closes, which hands the focus back.
    expect(closeMenu).toHaveBeenCalledTimes(1);
    expect(isDisabled('Train on ')).toBe(false);
    expect(mockFiles.size).toBe(0);
  });

  it('forgets what was trained on each account of theirs', async () => {
    keepGames(NED, 60, 1000);
    keepGames(NED_K, 70, 1000);
    for (const id of [NED, NED_K]) {
      await show(id);
      await press('Train on ');
      await finish(id.name);
    }
    await show(JOINED);
    expect(host.textContent).toContain('Trained on 70 games');
    await press('Forget the training');
    expect(host.textContent).not.toContain('Trained on');
    expect(mockFiles.size).toBe(0);
  });

  it("doesn't bring back what another tab forgot while it was tuned further", async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');
    keepGames(NED, 62, 1002);
    await reopen(NED);
    await press('Further tune');
    await act(async () => void forgetTraining(ctrl(), NED));
    await settled();
    await finish('Ned, further');
    expect(button('Train on ')).toBeDefined();
    expect(mockFiles.size).toBe(0);
  });

  it("doesn't bring back what another tab forgot as it was about to be tuned further", async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');
    keepGames(NED, 62, 1002);
    await reopen(NED);
    let read = () => {};
    mockReading = new Promise((resolve) => (read = resolve));
    await press('Further tune');
    await act(async () => void forgetTraining(ctrl(), NED));
    await settled();
    read();
    await settled();
    expect(mockTunings).toHaveLength(1);
    expect(button('Train on ')).toBeDefined();
    expect(mockFiles.size).toBe(0);
  });

  it("doesn't train anew what another tab forgot right after the press", async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');
    keepGames(NED, 62, 1002);
    await reopen(NED);
    let list = () => {};
    mockListing = new Promise((resolve) => (list = resolve));
    await press('Further tune');
    await act(async () => void forgetTraining(ctrl(), NED));
    await settled();
    list();
    await settled();
    await finish('Ned, further');
    expect(button('Train on ')).toBeDefined();
    expect(mockFiles.size).toBe(0);
  });

  it('trains on nobody before it knows what was learned from them', async () => {
    keepGames(NED, 60, 1000);
    let list = () => {};
    mockListing = new Promise((resolve) => (list = resolve));
    await show(NED);
    expect(isDisabled('Train on ')).toBe(true);
    list();
    await settled();
    await press('Train on ');
    await finish('Ned');
    expect(host.textContent).toContain('Trained on 60 games');
  });

  it('is done all the same when an old file stays, which goes the next time', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');
    keepGames(NED, 62, 1002);
    await reopen(NED);
    await press('Further tune');
    mockRemoves = false;
    await finish('Ned, further');
    expect(host.textContent).toContain('Trained on 62 games');
    expect(host.textContent).not.toContain('failed');
    await press('Forget the training');
    expect(host.textContent).not.toContain('Trained on');

    mockRemoves = true;
    await press('Train on ');
    await finish('Ned, again');
    expect([...mockFiles.values()].map(text)).toEqual(['Ned, again']);
  });

  it('clears what an app closed while it trained left', async () => {
    keepGames(NED, 60, 1000);
    keepGames(NED_K, 60, 1000);
    await show(NED);
    await press('Train on ');
    // As it is on the device then.
    const left = [...mockFiles.keys()];
    expect(left).toHaveLength(1);
    const held = Object.entries(localStorage).filter(([key]) => key.startsWith('training'));
    await press('Stop the training');
    mockFiles.set(left[0], bytes('Maia'));
    held.forEach(([key, text]) => localStorage.setItem(key, text as string));

    await reopen(NED);
    expect(button('Train on ')).toBeDefined();
    await show(NED_K);
    await press('Train on ');
    await finish('ned_k');
    expect([...mockFiles.values()].map(text)).toEqual(['ned_k']);
  });

  it('shows who is trained, and stops it, with another person chosen', async () => {
    keepGames(NED, 60, 1000);
    keepGames(NED_K, 60, 1000);
    await show(NED);
    await press('Train on ');
    await show(NED_K);
    expect(host.textContent).toContain('Training on Ned · 0%');
    expect(isDisabled('Train on ned_k')).toBe(true);
    await press('Stop the training');
    expect(isDisabled('Train on ned_k')).toBe(false);
  });

  it('offers a reload when a newer build took the files it needs', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockIsReplaced = true;
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    mockTunings[0].fail(new Error('HTTP 404'));
    await settled();
    expect(host.textContent).toContain('A new version is out.');
    expect(button('Reload')).toBeDefined();
  });

  it('waits for enough games to learn from', async () => {
    keepGames(NED, 49, 1000);
    await show(NED);
    expect(isDisabled('Train on ')).toBe(true);
    expect(host.textContent).toContain('Ned has 49');
  });

  it('keeps what is trained on an account while it is joined to another, and not of one split off', async () => {
    keepGames(NED, 60, 1000);
    keepGames(NED_K, 5, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');
    await show(JOINED);
    expect(host.textContent).toContain('Trained on 60 games');
    await press('Further tune');
    await finish('Both');
    expect(host.textContent).toContain('Trained on 65 games');
    await show(NED);
    expect(button('Train on ')).toBeDefined();
    await show(JOINED);
    expect(host.textContent).toContain('Trained on 65 games');
  });

  it('forgets what was trained on someone removed, and what is being trained', async () => {
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');
    await forget(NED);
    expect(mockFiles.size).toBe(0);

    // Added again in the same visit.
    keepGames(NED, 60, 1000);
    await show(JOINED);
    await show(NED);
    expect(host.textContent).not.toContain('Trained on');
    await press('Train on ');
    await forget(NED);
    await finish('Ned');
    expect(mockFiles.size).toBe(0);
  });

  it('takes in what another tab trained', async () => {
    keepGames(NED, 60, 1000);
    await show(NED);
    const key = 'training/trained-1';
    const trained = {
      network: 'trained-1',
      rating: 1500,
      games: 60,
      accounts: [{ ...NED, since: 941, until: 1000 }],
    };
    mockFiles.set('trained-1', bytes('Ned'));
    localStorage.setItem(key, JSON.stringify(trained));
    await act(async () =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'something' })),
    );
    await settled();
    expect(host.textContent).toContain('Trained on 60 games');
  });

  it('offers to train again whoever was trained the way it was before', async () => {
    keepGames(NED, 60, 1000);
    const before = {
      network: 'trained-1',
      rating: 1500,
      games: 60,
      accounts: [{ ...NED, since: 941, until: 1000 }],
    };
    mockFiles.set('trained-1', bytes('Ned'));
    localStorage.setItem('training/trained-1', JSON.stringify(before));
    await show(NED);
    expect(host.textContent).toContain('Trained on 60 games');
    expect(button('Further tune')!.textContent).not.toContain('new game');
    await press('Further tune');
    await finish('Ned, again');
    expect([...mockFiles.values()].map(text)).toEqual(['Ned, again']);
    expect(isDisabled('Further tune')).toBe(true);
  });

  it('counts a network whose file is gone for nothing', async () => {
    keepGames(NED, 60, 1000);
    await show(NED);
    await press('Train on ');
    await finish('Ned');
    mockFiles.clear();
    await reopen(NED);
    expect(button('Train on ')).toBeDefined();
  });
});
