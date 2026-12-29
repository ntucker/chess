import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  type Controller,
  DataProvider,
  getDefaultManagers,
  useController,
} from '@data-client/react';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import type { LiveShares } from '@/opportunity/walk';
import { lineKeys } from '@/lesson/select';
import { Superseded } from '@/lichess/explorer';
import * as accounts from '@/resources/accounts';
import { countsKey, getBoardCounts, getExplorerCounts } from '@/resources/explorer';
import { LichessTokens } from '@/resources/lichessTokens';
import { estimateKey, getMaiaShares } from '@/resources/maia';
import { type RepliesAsk, useAskReplies } from '@/resources/replies';

import { useLichessShares } from './useLichessShares';

const mockShares = jest.fn(async (_rating: number, _line: readonly string[]) => ({
  a7a6: 0.7,
  h7h6: 0.3,
}));
jest.mock('@/maia/engine', () => ({
  maiaExpects: async (rating: number, line: readonly string[]) => ({
    shares: await mockShares(rating, line),
    fingerprint: new Float32Array(),
  }),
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
const SPOT = { line: LINE, key: lineKeys(LINE).at(-1)! };
const AT = countsKey(1400, SPOT.key);
const COUNTED = { counts: { a7a6: 600, h7h6: 300 }, total: 1000 };
const THIN = { counts: { a7a6: 30 }, total: 40 };
const ACCOUNT = { username: 'player', token: 'token' };

let root: Root | undefined;
const shown: (LiveShares | undefined)[] = [];
const asked: Parameters<typeof getBoardCounts>[0][] = [];
const controllers: Controller[] = [];

/** The lesson list, beside a set-up finder asking `asks`. */
function Shares({
  wanted,
  asks,
}: {
  readonly wanted: boolean;
  readonly asks: readonly RepliesAsk[];
}) {
  controllers.push(useController());
  useAskReplies(asks);
  shown.push(useLichessShares(LINE, 1400, wanted));
  return null;
}

const render = (wanted = true, inFront = true, asks: readonly RepliesAsk[] = []) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <DataProvider managers={() => [new LichessTokens(), ...getDefaultManagers()]}>
        <InFront value={inFront}>
          <Shares wanted={wanted} asks={asks} />
        </InFront>
      </DataProvider>,
    );
  });

const signIn = (lichess: typeof ACCOUNT | undefined) =>
  jest.spyOn(accounts.getLichessSignedIn, 'fetch').mockImplementation(async () => ({
    lichess,
    chesscom: undefined,
  }));

/** The explorer answers the board's questions with `answer`. */
const counted = (answer: typeof COUNTED | typeof THIN) =>
  jest.spyOn(getBoardCounts, 'fetch').mockImplementation(async (at) => {
    asked.push(at);
    return { ...at, ...answer };
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  counted(COUNTED);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  shown.length = 0;
  asked.length = 0;
  controllers.length = 0;
  mockShares.mockClear();
  jest.restoreAllMocks();
});

describe('useLichessShares', () => {
  it("gives lichess's shares in the band where the line leads", async () => {
    signIn(ACCOUNT);
    await render();
    expect(asked).toEqual([AT]);
    expect(shown.at(-1)).toEqual({
      shares: { a7a6: 0.6, h7h6: 0.3 },
      source: { from: 'lichess', band: 1400 },
    });
    expect(mockShares).not.toHaveBeenCalled();
  });

  it("gives Maia's estimate where too few games reach the position", async () => {
    signIn(ACCOUNT);
    counted(THIN);
    await render();
    expect(shown.at(-1)).toEqual({
      shares: { a7a6: 0.7, h7h6: 0.3 },
      mistakesMade: 0.75,
      source: { from: 'maia', rating: 1500 },
    });
    // The 1400–1599 band's network.
    expect(mockShares.mock.calls).toEqual([[1500, LINE]]);
  });

  it("gives no shares from a handful of games before Maia's estimate is in", async () => {
    signIn(ACCOUNT);
    counted(THIN);
    mockShares.mockImplementationOnce(() => new Promise(() => {}));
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
    jest.mocked(getBoardCounts.fetch).mockImplementationOnce(async (at) => {
      asked.push(at);
      throw new Superseded(`${at.band}`);
    });
    await render();
    expect(asked).toEqual([AT, AT]);
    expect(shown.at(-1)?.source).toEqual({ from: 'lichess', band: 1400 });
  });

  it('reads what the set-up finder already asked, asking for neither again', async () => {
    signIn(ACCOUNT);
    await render(false);
    await act(async () => {
      const ctrl = controllers.at(-1)!;
      ctrl.setResponse(getExplorerCounts, AT, { ...AT, ...THIN });
      const key = estimateKey(1500, LINE);
      ctrl.setResponse(getMaiaShares, key, { ...key, shares: { a7a6: 1 } });
    });
    await render();
    expect(shown.at(-1)).toEqual({
      shares: { a7a6: 1 },
      mistakesMade: 0.75,
      source: { from: 'maia', rating: 1500 },
    });
    expect(asked).toEqual([]);
    expect(mockShares).not.toHaveBeenCalled();
  });

  it('gives none, asking Maia once, when its estimate fails', async () => {
    signIn(ACCOUNT);
    counted(THIN);
    mockShares.mockImplementationOnce(async () => Promise.reject(new Error('threw')));
    await render();
    expect(mockShares).toHaveBeenCalledTimes(1);
    expect(shown.at(-1)).toBeUndefined();
  });

  it('shares one question with the set-up finder, asked again when the board drops it', async () => {
    signIn(ACCOUNT);
    let drop = () => {};
    jest.mocked(getBoardCounts.fetch).mockImplementationOnce((at) => {
      asked.push(at);
      return new Promise((_, reject) => {
        drop = () => reject(new Superseded(`${at.band}`));
      });
    });
    const finder = jest
      .spyOn(getExplorerCounts, 'fetch')
      .mockImplementation(async (at) => ({ ...at, ...COUNTED }));
    const asks: RepliesAsk[] = [{ source: { from: 'lichess', band: 1400 }, spot: SPOT }];
    await render();
    await render(true, true, asks);
    expect(asked).toEqual([AT]);
    expect(finder).not.toHaveBeenCalled();
    // The board leaves, and its question is dropped before it is sent.
    await render(false, true, asks);
    await act(async () => drop());
    expect(finder).toHaveBeenCalledTimes(1);
    await render();
    expect(shown.at(-1)?.source).toEqual({ from: 'lichess', band: 1400 });
    expect(asked).toEqual([AT]);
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
