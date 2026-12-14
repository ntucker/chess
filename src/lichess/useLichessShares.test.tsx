import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DataProvider } from '@data-client/react';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import type { LiveShares } from '@/lesson/select';
import { lineKeys } from '@/lesson/select';
import * as accounts from '@/resources/accounts';
import * as explorer from '@/resources/explorer';

import { SETTLE_MS, useLichessShares } from './useLichessShares';

const mockShares = jest.fn(async (_rating: number, _line: readonly string[]) => ({
  a7a6: 0.7,
  h7h6: 0.3,
}));
jest.mock('@/maia/engine', () => ({
  maiaShares: (rating: number, line: readonly string[]) => mockShares(rating, line),
}));

/** The Stafford Gambit after 4...dxc6 5.d3, Black to move. */
const LINE: readonly Uci[] = [
  'e2e4',
  'e7e5',
  'g1f3',
  'g8f6',
  'f3e5',
  'b8c6',
  'e5c6',
  'd7c6',
  'd2d3',
];
const KEY = lineKeys(LINE).at(-1);
const ACCOUNT = { username: 'player', token: 'token' };

let root: Root | undefined;
const shown: (LiveShares | undefined)[] = [];
const asked: [number, string][] = [];

function Shares({ line, wanted }: { readonly line: readonly Uci[]; readonly wanted: boolean }) {
  shown.push(useLichessShares(line, lineKeys(line).at(-1)!, 1400, wanted));
  return null;
}

const render = (wanted = true, inFront = true, line = LINE) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <DataProvider>
        <InFront value={inFront}>
          <Shares line={line} wanted={wanted} />
        </InFront>
      </DataProvider>,
    );
  });

/** Lets the board rest on the position long enough for lichess to be asked, and the answers land. */
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(SETTLE_MS);
  });

const signIn = (lichess: typeof ACCOUNT | undefined) =>
  jest.spyOn(accounts.getAccounts, 'fetch').mockImplementation(async () => ({
    lichess,
    chesscom: undefined,
  }));

const counted = (counts: Record<string, number>, total: number) =>
  jest.spyOn(explorer.getExplorerCounts, 'fetch').mockImplementation(async (band, key) => {
    asked.push([band, key]);
    return { band, position: key, counts, total };
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  shown.length = 0;
  asked.length = 0;
  mockShares.mockClear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useLichessShares', () => {
  it("asks lichess's explorer in the band at once, then where the board rests", async () => {
    signIn(ACCOUNT);
    counted({ a7a6: 600, h7h6: 300 }, 1000);
    await render(true, true, LINE.slice(0, -1));
    await settle();
    expect(asked).toEqual([[1400, lineKeys(LINE).at(-2)]]);
    // Stepped on: the new position waits until the board has stayed there.
    await render();
    await act(async () => jest.advanceTimersByTimeAsync(SETTLE_MS - 1));
    expect(asked).toHaveLength(1);
    await settle();
    expect(asked.at(-1)).toEqual([1400, KEY]);
    expect(shown.at(-1)).toEqual({
      shares: { a7a6: 0.6, h7h6: 0.3 },
      source: { from: 'lichess', band: 1400 },
    });
    expect(mockShares).not.toHaveBeenCalled();
  });

  /** Answers each question only when the test says, in order. */
  const answerLater = () => {
    const answers: (() => void)[] = [];
    jest.spyOn(explorer.getExplorerCounts, 'fetch').mockImplementation(
      (band, key) =>
        new Promise((resolve) => {
          asked.push([band, key]);
          answers.push(() => resolve({ band, position: key, counts: { a7a6: 600 }, total: 1000 }));
        }),
    );
    return answers;
  };

  it('asks only where the board rests when the last answer comes', async () => {
    signIn(ACCOUNT);
    const answers = answerLater();
    await render(true, true, LINE.slice(0, -2));
    await settle();
    // The board rests on two positions while lichess hasn't answered the first.
    await render(true, true, LINE.slice(0, -1));
    await settle();
    await render();
    await settle();
    expect(asked).toEqual([[1400, lineKeys(LINE).at(-3)]]);
    await act(async () => answers[0]());
    expect(asked).toEqual([
      [1400, lineKeys(LINE).at(-3)],
      [1400, KEY],
    ]);
  });

  it('drops the question it waited to ask once the screen is behind another', async () => {
    signIn(ACCOUNT);
    const answers = answerLater();
    await render(true, true, LINE.slice(0, -1));
    await settle();
    // Rests on the next position while the first waits: its question waits too.
    await render();
    await settle();
    await render(true, false);
    await act(async () => answers[0]());
    expect(asked).toEqual([[1400, lineKeys(LINE).at(-2)]]);
  });

  it("gives Maia's estimate for the band where too few games reach the position", async () => {
    signIn(ACCOUNT);
    counted({ a7a6: 30 }, 40);
    await render();
    await settle();
    // 40 games are too few to judge: the 1400–1599 band's network, Maia 1500, stands in.
    expect(mockShares).toHaveBeenCalledWith(1500, LINE);
    expect(shown.at(-1)).toEqual({
      shares: { a7a6: 0.7, h7h6: 0.3 },
      source: { from: 'maia', rating: 1500 },
    });
  });

  it.each([
    ['signed out', undefined, true, true],
    ['not wanted', ACCOUNT, false, true],
    ['behind another screen', ACCOUNT, true, false],
  ])('asks nothing %s', async (_case, account, wanted, inFront) => {
    signIn(account);
    counted({ a7a6: 600 }, 1000);
    await render(wanted, inFront);
    await settle();
    expect(asked).toEqual([]);
    expect(shown.every((shares) => shares === undefined)).toBe(true);
  });
});
