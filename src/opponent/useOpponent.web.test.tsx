import { DataProvider } from '@data-client/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { storageKey } from '@/context/storage';
import { type PlayedPerson, playedPerson } from '@/profile/person';
import type { ProfileGame, ProfileId } from '@/profile/profile';
import { profileOf } from '@/profile/profile.fixture';
import { type Trained, TRAINING_VERSION, trainedText } from '@/profile/training';

import { useKnownOpponent, useOpponent, useTrainedRating } from './useOpponent';

const NED: ProfileId = { site: 'lichess', name: 'Ned' };

let mockChosen: ProfileId | undefined;
const mockSet = 'stockfish-full';
jest.mock('@/settings/SettingsProvider', () => {
  const useSettings = () => ({ opponent: mockSet, profile: mockChosen });
  return { useSettings, useKnownSettings: useSettings };
});
let mockPerson: PlayedPerson | undefined;
jest.mock('@/resources/profiles', () => ({ usePlayedPerson: () => mockPerson }));
/** What the device answers when asked for the networks it keeps. */
let mockFiles: Promise<readonly string[]>;
jest.mock('@/files/savedFile', () => ({ savedFiles: () => mockFiles }));
// Its networks are files that only Metro resolves.
jest.mock('@/maia/engine', () => ({}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
beforeEach(() => {
  localStorage.clear();
  mockChosen = NED;
  mockPerson = undefined;
  mockFiles = Promise.resolve([]);
});
afterEach(() => {
  act(() => root?.unmount());
  jest.restoreAllMocks();
});

/** What the hooks answer once all that settles has: who plays, who is known to, and the rating shown. */
async function read() {
  let answer: unknown[] = [];
  function Reader() {
    answer = [useOpponent(), useKnownOpponent(), useTrainedRating()];
    return null;
  }
  act(() => root?.unmount());
  root = createRoot(document.createElement('div'));
  await act(async () =>
    root!.render(
      <DataProvider>
        <Reader />
      </DataProvider>,
    ),
  );
  // The device's answer is only promises, which have all settled by the next task.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return answer;
}

/** Has the device keep a network that started from Maia at 1600 and learned from Ned's games. */
function train() {
  const trained: Trained = {
    network: 'trained-1',
    version: TRAINING_VERSION,
    rating: 1600,
    games: 60,
    accounts: [{ ...NED, since: 1, until: 2 }],
  };
  localStorage.setItem(storageKey('training/trained-1'), trainedText(trained));
  mockFiles = Promise.resolve(['trained-1']);
}

describe('useOpponent', () => {
  it('is the step set for nobody in particular, or for someone nothing is trained on', async () => {
    expect(await read()).toEqual([mockSet, mockSet, undefined]);
    mockChosen = undefined;
    expect(await read()).toEqual([mockSet, mockSet, undefined]);
  });

  it('is not known until the device says what is trained, or fails to', async () => {
    mockFiles = new Promise(() => {});
    expect(await read()).toEqual([mockSet, undefined, undefined]);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFiles = Promise.reject(new Error('Blocked'));
    expect(await read()).toEqual([mockSet, mockSet, undefined]);
  });

  it('is the Maia their network started from', async () => {
    train();
    expect(await read()).toEqual([1600, 1600, 1600]);
  });
});

describe('useTrainedRating', () => {
  const rated = (speed: ProfileGame['speed'], rating: number): ProfileGame => ({
    at: 1,
    site: 'chess.com',
    speed,
    side: 'white',
    moves: [],
    movedIn: [],
    rating,
  });

  it("is the person's at the pace that counts, then at any, then the level their network started at", async () => {
    train();
    const shown = async () => (await read())[2];
    const ned = profileOf(rated('blitz', 1437), rated('rapid', 1700));
    mockPerson = playedPerson(ned, 'rapid');
    expect(await shown()).toBe(1700);
    mockPerson = playedPerson(ned, 'classical');
    expect(await shown()).toBe(1437);
    mockPerson = playedPerson(profileOf());
    expect(await shown()).toBe(1600);
  });
});
