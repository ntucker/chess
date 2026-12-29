import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DataProvider, getDefaultManagers } from '@data-client/react';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import { uciLine } from '@/lesson/lesson.fixture';
import type { LiveShares } from '@/opportunity/walk';
import * as accounts from '@/resources/accounts';
import { getBoardCounts } from '@/resources/explorer';
import { LichessTokens } from '@/resources/lichessTokens';

import { useLevelShares } from './useLevelShares';

const MAIA = { f2f4: 0.7, g1f3: 0.3 };
const mockShares = jest.fn(async (_rating: number, _line: readonly string[]) => MAIA);
jest.mock('@/maia/engine', () => ({
  maiaExpects: async (rating: number, line: readonly string[]) => ({
    shares: await mockShares(rating, line),
    fingerprint: new Float32Array(64),
  }),
}));

const LINE = uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'a6');
const ACCOUNT = { username: 'player', token: 'token' };
const FROM_MAIA = { shares: MAIA, mistakesMade: 0.75, source: { from: 'maia', rating: 1500 } };

let root: Root | undefined;
const answers: (LiveShares | undefined)[] = [];
const shown = () => answers.at(-1);

function Level({ line, wanted }: { line: readonly Uci[]; wanted: boolean }) {
  answers.push(useLevelShares(line, 1500, wanted));
  return null;
}

const render = ({ line = LINE as readonly Uci[], wanted = true, inFront = true } = {}) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <DataProvider managers={() => [new LichessTokens(), ...getDefaultManagers()]}>
        <InFront value={inFront}>
          <Level line={line} wanted={wanted} />
        </InFront>
      </DataProvider>,
    );
  });

const signIn = (lichess: typeof ACCOUNT | undefined) =>
  jest.spyOn(accounts.getLichessSignedIn, 'fetch').mockImplementation(async () => ({
    lichess,
    chesscom: undefined,
  }));

let counts: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  answers.length = 0;
  counts = jest
    .spyOn(getBoardCounts, 'fetch')
    .mockImplementation(async (at) => ({ ...at, counts: { f2f4: 250, g1f3: 600 }, total: 1000 }));
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  mockShares.mockReset().mockResolvedValue(MAIA);
  jest.restoreAllMocks();
});

describe('useLevelShares', () => {
  it("asks lichess for the level's shares", async () => {
    signIn(ACCOUNT);
    await render();
    expect(shown()).toEqual({
      shares: { f2f4: 0.25, g1f3: 0.6 },
      source: { from: 'lichess', band: 1400 },
    });
    expect(mockShares).not.toHaveBeenCalled();
  });

  it('asks Maia while signed out, and keeps its answer behind another screen', async () => {
    signIn(undefined);
    await render();
    expect(shown()).toEqual(FROM_MAIA);
    expect(mockShares.mock.calls).toEqual([[1500, LINE]]);
    expect(counts).not.toHaveBeenCalled();
    await render({ inFront: false });
    expect(shown()).toEqual(FROM_MAIA);
    expect(mockShares).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unless wanted', { wanted: false }],
    ['behind another screen', { inFront: false }],
  ])('asks nothing %s', async (_case, props) => {
    signIn(undefined);
    await render(props);
    expect(shown()).toBeUndefined();
    expect(mockShares).not.toHaveBeenCalled();
  });

  const NEXT = { f2f4: 0.2, g1f3: 0.8 };
  const FROM_NEXT = { ...FROM_MAIA, shares: NEXT };

  it.each([
    ['first', [0, 1], [undefined, FROM_NEXT]],
    ['last', [1, 0], [FROM_NEXT, FROM_NEXT]],
  ])(
    "shows none of one position's shares at the next when it answers %s",
    async (_case, order, expected) => {
      signIn(undefined);
      const answer: ((shares: typeof MAIA) => void)[] = [];
      mockShares.mockImplementation(() => new Promise((resolve) => answer.push(resolve)));
      await render();
      await render({ line: LINE.slice(0, -1) });
      expect(shown()).toBeUndefined();
      for (const [step, position] of order.entries()) {
        await act(async () => answer[position]([MAIA, NEXT][position]));
        expect(shown()).toEqual(expected[step]);
      }
    },
  );
});
