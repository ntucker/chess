import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';

import { KEEP_MS, EnginesWhileNeeded, useNeedsPatricia, useNeedsStockfish } from './demand';

// The settings pick Maia for both, so only screens ask for Stockfish.
const mockSettings: { evaluationEngine: string; opponent: number | string } = {
  evaluationEngine: 'maia',
  opponent: 1500,
};
/** Whether the remembered settings have been read. */
let mockIsLoaded = true;
jest.mock('@/settings/SettingsProvider', () => ({
  useKnownSettings: () => (mockIsLoaded ? mockSettings : undefined),
}));

/** Whether the device has said who plays yet. */
let mockIsKnown = true;
jest.mock('@/opponent/useOpponent', () => ({
  useKnownOpponent: () => (mockIsKnown ? mockSettings.opponent : undefined),
}));

// How many hosts are mounted now, and how many were ever started.
let hosts = 0;
let starts = 0;
function Host() {
  useEffect(() => {
    hosts += 1;
    starts += 1;
    return () => {
      hosts -= 1;
    };
  }, []);
  return null;
}

// Whether full Stockfish's host is mounted.
let fullHost = false;
function FullHost() {
  useEffect(() => {
    fullHost = true;
    return () => {
      fullHost = false;
    };
  }, []);
  return null;
}

// Whether Patricia's host is mounted.
let patriciaHost = false;
function PatriciaHost() {
  useEffect(() => {
    patriciaHost = true;
    return () => {
      patriciaHost = false;
    };
  }, []);
  return null;
}

/** A screen that needs Stockfish (true), Patricia, or neither (false). */
function Screen({ needed }: { readonly needed: boolean | 'patricia' }) {
  useNeedsStockfish(needed === true);
  useNeedsPatricia(needed === 'patricia');
  return null;
}

let root: Root | undefined;
/**
 * Renders one screen per entry, each needing Stockfish (true), Patricia, or
 * neither, or needing Stockfish from behind another screen ('behind').
 */
const render = (screens: readonly (boolean | 'patricia' | 'behind')[]) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <EnginesWhileNeeded
        hosts={{
          stockfish: <Host />,
          'stockfish-full': <FullHost />,
          patricia: <PatriciaHost />,
        }}
      >
        {screens.map((needed, n) => (
          <InFront key={n} value={needed !== 'behind'}>
            <Screen needed={needed === 'behind' || needed} />
          </InFront>
        ))}
      </EnginesWhileNeeded>,
    );
  });

/** Lets `ms` pass. */
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  mockSettings.evaluationEngine = 'maia';
  mockIsLoaded = true;
  mockIsKnown = true;
  mockSettings.opponent = 1500;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  jest.useRealTimers();
});

describe('EnginesWhileNeeded', () => {
  it('runs Stockfish while a screen needs it, and a minute after', async () => {
    await render([false]);
    expect(hosts).toBe(0);
    await render([true]);
    expect(hosts).toBe(1);
    await render([false]);
    await wait(KEEP_MS - 1);
    expect(hosts).toBe(1);
    await wait(1);
    expect(hosts).toBe(0);
  });

  it('keeps the same engine for a screen that needs it again within the minute', async () => {
    starts = 0;
    await render([true]);
    await render([false]);
    await wait(KEEP_MS - 1);
    await render([true]);
    await wait(KEEP_MS);
    expect(starts).toBe(1);
  });

  it('counts a screen that needs it only while that screen is in front', async () => {
    await render(['behind']);
    expect(hosts).toBe(0);
    await render([true]);
    expect(hosts).toBe(1);
    await render(['behind']);
    await wait(KEEP_MS);
    expect(hosts).toBe(0);
  });

  it('keeps it running until the last screen that needs it lets go', async () => {
    await render([true, true]);
    expect(hosts).toBe(1);
    await render([true]);
    await wait(KEEP_MS);
    expect(hosts).toBe(1);
    await render([]);
    await wait(KEEP_MS);
    expect(hosts).toBe(0);
  });

  it('runs it while the settings use it, whatever the screens need', async () => {
    mockSettings.evaluationEngine = 'stockfish';
    await render([]);
    expect(hosts).toBe(1);
  });

  it('starts no evaluation engine before the remembered settings are read', async () => {
    mockSettings.evaluationEngine = 'stockfish';
    mockIsLoaded = false;
    await render([]);
    expect(hosts).toBe(0);
    mockIsLoaded = true;
    await render([]);
    expect(hosts).toBe(1);
  });

  it('runs full Stockfish only while it is the opponent, and a minute after', async () => {
    mockSettings.opponent = 'stockfish-full';
    await render([]);
    expect(fullHost).toBe(true);
    expect(hosts).toBe(0);
    mockSettings.opponent = 'stockfish';
    await render([]);
    expect(hosts).toBe(1);
    await wait(KEEP_MS - 1);
    expect(fullHost).toBe(true);
    await wait(1);
    expect(fullHost).toBe(false);
  });

  it('starts no opponent before it is known who plays', async () => {
    mockSettings.opponent = 'stockfish-full';
    mockIsKnown = false;
    await render([]);
    expect(fullHost).toBe(false);
    mockIsKnown = true;
    await render([]);
    expect(fullHost).toBe(true);
  });

  it('runs Patricia, not Stockfish, while a screen needs it, and a minute after', async () => {
    await render(['patricia']);
    expect(patriciaHost).toBe(true);
    expect(hosts).toBe(0);
    await render([false]);
    await wait(KEEP_MS);
    expect(patriciaHost).toBe(false);
  });

  it('runs Patricia while one of its steps is the opponent, and a minute after', async () => {
    mockSettings.opponent = 'patricia-2k';
    await render([]);
    expect(patriciaHost).toBe(true);
    expect(hosts).toBe(0);
    mockSettings.opponent = 1500;
    await render([]);
    await wait(KEEP_MS - 1);
    expect(patriciaHost).toBe(true);
    await wait(1);
    expect(patriciaHost).toBe(false);
  });
});
