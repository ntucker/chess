import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import { playedPerson } from '@/profile/person';
import { NED, profileOf } from '@/profile/profile.fixture';
import type { Trained } from '@/profile/training';

import { useKnownOpponent, useOpponent, useTrainedRating } from './useOpponent';

let mockChosen: typeof NED | undefined;
jest.mock('@/settings/SettingsProvider', () => ({
  useSettings: () => ({ opponent: 'stockfish-full', profile: mockChosen }),
}));
/** What the device answered of the training; undefined while it hasn't. */
let mockAnswer: { readonly trained?: Partial<Trained> } | undefined;
let mockError: Error | undefined;
jest.mock('@data-client/react', () => ({
  useDLE: () => ({ data: mockAnswer, error: mockError }),
}));
jest.mock('@/resources/training', () => ({ useTrained: () => mockAnswer?.trained }));
let mockPerson: ReturnType<typeof playedPerson> | undefined;
jest.mock('@/resources/profiles', () => ({ usePlayedPerson: () => mockPerson }));

/** What the hooks answer: who plays, who is known to, and the rating shown for them. */
async function read() {
  let answer: unknown[] = [];
  function Reader() {
    answer = [useOpponent(), useKnownOpponent(), useTrainedRating()];
    return null;
  }
  const root = createRoot();
  await act(async () => root.render(<Reader />));
  await act(async () => root.unmount());
  return answer;
}

const SET = 'stockfish-full';

beforeEach(() => {
  mockChosen = NED;
  mockAnswer = mockError = mockPerson = undefined;
});

describe('useOpponent', () => {
  it('is the step set for nobody in particular, or for someone nothing is trained on', async () => {
    mockChosen = undefined;
    expect(await read()).toEqual([SET, SET, undefined]);
    mockChosen = NED;
    mockAnswer = {};
    expect(await read()).toEqual([SET, SET, undefined]);
  });

  it('is not known until the device says what is trained, or fails to', async () => {
    expect(await read()).toEqual([SET, undefined, undefined]);
    mockError = new Error('Blocked');
    expect(await read()).toEqual([SET, SET, undefined]);
  });

  it('is the Maia a network started from, shown by the rating of the person', async () => {
    mockAnswer = { trained: { rating: 1600 } };
    // None of their games says.
    expect(await read()).toEqual([1600, 1600, 1600]);
    const ned = profileOf();
    const rated = {
      at: 1,
      site: 'chess.com',
      speed: 'blitz',
      side: 'white',
      rating: 1437,
    } as const;
    mockPerson = playedPerson({ ...ned, games: [{ ...rated, moves: [], movedIn: [] }] });
    expect(await read()).toEqual([1600, 1600, 1437]);
    // At a pace they have no game at.
    mockPerson = playedPerson(mockPerson.whole, 'rapid');
    expect(await read()).toEqual([1600, 1600, 1437]);
  });
});
