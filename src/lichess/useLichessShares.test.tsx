import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DataProvider, getDefaultManagers } from '@data-client/react';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import type { LiveShares } from '@/lesson/select';
import { lineKeys } from '@/lesson/select';
import { Superseded } from '@/lichess/explorer';
import * as accounts from '@/resources/accounts';
import { getBandShares } from '@/resources/bandShares';
import { LichessTokens } from '@/resources/lichessTokens';

import { useLichessShares } from './useLichessShares';

// getBandShares would load Maia's engine, which these tests never ask.
jest.mock('@/maia/engine', () => ({}));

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
const ACCOUNT = { username: 'player', token: 'token' };

let root: Root | undefined;
const shown: (LiveShares | undefined)[] = [];
const asked: [number, readonly Uci[]][] = [];

function Shares({ wanted }: { readonly wanted: boolean }) {
  shown.push(useLichessShares(LINE, 1400, wanted));
  return null;
}

const render = (wanted = true, inFront = true) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <DataProvider managers={() => [new LichessTokens(), ...getDefaultManagers()]}>
        <InFront value={inFront}>
          <Shares wanted={wanted} />
        </InFront>
      </DataProvider>,
    );
  });

const signIn = (lichess: typeof ACCOUNT | undefined) =>
  jest.spyOn(accounts.getLichessSignedIn, 'fetch').mockImplementation(async () => ({
    lichess,
    chesscom: undefined,
  }));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  jest.spyOn(getBandShares, 'fetch').mockImplementation(async (band, line) => {
    asked.push([band, line]);
    const position = lineKeys(line).at(-1)!;
    return { counts: { band, position, counts: { a7a6: 600, h7h6: 300 }, total: 1000 } };
  });
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  shown.length = 0;
  asked.length = 0;
  jest.restoreAllMocks();
});

describe('useLichessShares', () => {
  it("gives lichess's shares in the band where the line leads", async () => {
    signIn(ACCOUNT);
    await render();
    expect(asked).toEqual([[1400, LINE]]);
    expect(shown.at(-1)).toEqual({
      shares: { a7a6: 0.6, h7h6: 0.3 },
      source: { from: 'lichess', band: 1400 },
    });
  });

  it("gives Maia's estimate where too few games reach the position", async () => {
    signIn(ACCOUNT);
    jest.spyOn(getBandShares, 'fetch').mockImplementation(async (band, line) => ({
      counts: { band, position: lineKeys(line).at(-1)!, counts: { a7a6: 30 }, total: 40 },
      estimate: { rating: 1500, moves: line.join(' '), shares: { a7a6: 0.7, h7h6: 0.3 } },
    }));
    await render();
    expect(shown.at(-1)).toEqual({
      shares: { a7a6: 0.7, h7h6: 0.3 },
      source: { from: 'maia', rating: 1500 },
    });
  });

  it("gives no shares from a handful of games before Maia's estimate is in", async () => {
    signIn(ACCOUNT);
    jest.spyOn(getBandShares, 'fetch').mockImplementation(async (band, line) => ({
      counts: { band, position: lineKeys(line).at(-1)!, counts: { a7a6: 30 }, total: 40 },
    }));
    await render();
    expect(shown.at(-1)).toBeUndefined();
  });

  it('keeps the shares it has while the screen is behind another, asking nothing', async () => {
    signIn(ACCOUNT);
    await render();
    await render(true, false);
    expect(asked).toHaveLength(1);
    expect(shown.at(-1)?.source).toEqual({ from: 'lichess', band: 1400 });
  });

  it('asks again where the board is when its question was dropped', async () => {
    signIn(ACCOUNT);
    // Dropped while it waited: the board left and came back, sharing the request.
    const fetched = jest.mocked(getBandShares.fetch);
    const answer = fetched.getMockImplementation()!;
    fetched.mockImplementationOnce(async (band, line) => {
      asked.push([band, line]);
      throw new Superseded(`${band}`);
    });
    fetched.mockImplementation(answer);
    await render();
    expect(asked).toEqual([
      [1400, LINE],
      [1400, LINE],
    ]);
    expect(shown.at(-1)?.source).toEqual({ from: 'lichess', band: 1400 });
  });

  it.each([
    ['signed out', undefined, true, true],
    ['not wanted', ACCOUNT, false, true],
    ['behind another screen', ACCOUNT, true, false],
  ])('asks nothing %s', async (_case, account, wanted, inFront) => {
    signIn(account);
    await render(wanted, inFront);
    expect(asked).toEqual([]);
    expect(shown.every((shares) => shares === undefined)).toBe(true);
  });
});
