import { DataProvider } from '@data-client/react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { storageKey } from '@/context/storage';
import { maiaMove } from '@/maia/engine';
import type { Opponent } from '@/opponent/opponent';
import { useKnownOpponent } from '@/opponent/useOpponent';
import { TRAINING_VERSION, trainedText } from '@/profile/training';
import { SettingsProvider } from '@/settings/SettingsProvider';

import { useWarmOpponent } from './opponent';

// The web's first render has the default settings, as the pre-rendered page
// does: an engine started from those is a download for nothing.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Its networks are files that only Metro resolves.
jest.mock('@/maia/engine', () => ({ maiaMove: jest.fn() }));
/** What the device answers when asked for the networks it keeps. */
let mockFiles: Promise<readonly string[]>;
jest.mock('@/files/savedFile', () => ({ savedFiles: () => mockFiles }));

const NED = { site: 'lichess', name: 'Ned' } as const;

let root: Root;
beforeEach(() => {
  localStorage.clear();
  mockFiles = Promise.resolve([]);
  jest.mocked(maiaMove).mockReset().mockResolvedValue('e2e4');
});
afterEach(() => act(async () => root.unmount()));

function Screen() {
  useWarmOpponent(useKnownOpponent());
  return null;
}

/** Opens a page that plays, with `settings` saved, and answers which of Maia's ratings started. */
async function open(settings?: object) {
  if (settings) localStorage.setItem('settings', JSON.stringify(settings));
  root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      <DataProvider>
        <SettingsProvider>
          <Screen />
        </SettingsProvider>
      </DataProvider>,
    ),
  );
  return started();
}
const started = () => jest.mocked(maiaMove).mock.calls.map(([rating]) => rating);

it.each<[Opponent, readonly Opponent[]]>([
  [1900, [1900]],
  ['stockfish', []],
])('starts only what the saved opponent %s needs', async (opponent, needed) => {
  expect(await open({ opponent })).toEqual(needed);
});

it('starts the default where nothing is saved', async () => {
  expect(await open()).toEqual([1500]);
});

it('starts nothing for a saved person until the device says what is trained on them', async () => {
  localStorage.setItem(
    storageKey('training/trained-1'),
    trainedText({
      network: 'trained-1',
      version: TRAINING_VERSION,
      rating: 1600,
      games: 60,
      accounts: [{ ...NED, since: 1, until: 2 }],
    }),
  );
  let answer!: (files: readonly string[]) => void;
  mockFiles = new Promise((resolve) => (answer = resolve));
  expect(await open({ profile: NED, people: [{ ...NED, level: 1100 }] })).toEqual([]);
  await act(async () => answer(['trained-1']));
  expect(started()).toEqual([1600]);
});
