import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DataProvider, getDefaultManagers } from '@data-client/react';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';
import type { Uci } from '@/lesson/lesson';
import { sampleView, uciLine } from '@/lesson/lesson.fixture';
import type { LessonView } from '@/lesson/view';
import type { LiveShares } from '@/opportunity/walk';
import { game, profileOf } from '@/profile/profile.fixture';
import * as accounts from '@/resources/accounts';
import { getBoardCounts } from '@/resources/explorer';
import { LichessTokens } from '@/resources/lichessTokens';

import { useLevelShares } from './useLevelShares';

const MAIA = { f2f4: 0.7, g1f3: 0.3 };
const mockShares = jest.fn(async (_rating: number, _line: readonly string[]) => MAIA);
jest.mock('@/maia/engine', () => ({
  maiaShares: (rating: number, line: readonly string[]) => mockShares(rating, line),
}));

/** Past the sample guide, where the person played 4.f4 once. */
const PAST = ['e4', 'c6', 'd4', 'd5', 'e5', 'a6'];
const LINE = uciLine(...PAST);
const PROFILE = profileOf(game('white', ...PAST, 'f4'));
const ACCOUNT = { username: 'player', token: 'token' };
const FROM_MAIA = { shares: MAIA, source: { from: 'maia', rating: 1500 } };

let root: Root | undefined;
const answers: (LiveShares | undefined)[] = [];
const shown = () => answers.at(-1);

function Level({ view, line }: { view: LessonView | undefined; line: readonly Uci[] }) {
  answers.push(useLevelShares(view, line, 1500));
  return null;
}

const render = (view: LessonView | undefined, line: readonly Uci[] = LINE, inFront = true) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <DataProvider managers={() => [new LichessTokens(), ...getDefaultManagers()]}>
        <InFront value={inFront}>
          <Level view={view} line={line} />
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
  mockShares.mockClear();
  jest.restoreAllMocks();
});

describe('useLevelShares', () => {
  const against = sampleView(PAST, { profile: PROFILE });

  it("asks lichess for the level's shares where the guide counts none", async () => {
    signIn(ACCOUNT);
    await render(against);
    expect(shown()).toEqual({
      shares: { f2f4: 0.25, g1f3: 0.6 },
      source: { from: 'lichess', band: 1400 },
    });
    expect(mockShares).not.toHaveBeenCalled();
  });

  it('asks Maia while signed out, and keeps its answer behind another screen', async () => {
    signIn(undefined);
    await render(against);
    expect(shown()).toEqual(FROM_MAIA);
    expect(mockShares.mock.calls).toEqual([[1500, LINE]]);
    expect(counts).not.toHaveBeenCalled();
    await render(against, LINE, false);
    expect(shown()).toEqual(FROM_MAIA);
    expect(mockShares).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['with nobody played against', sampleView(PAST), true],
    ['where no list shows', undefined, true],
    ['behind another screen', against, false],
  ])('asks nothing %s', async (_case, view, inFront) => {
    signIn(undefined);
    await render(view, LINE, inFront);
    expect(shown()).toBeUndefined();
    expect(mockShares).not.toHaveBeenCalled();
  });

  it('asks where the guide counts every listed move but leaves out a common one', async () => {
    signIn(undefined);
    const listing = (...shares: number[]): LessonView => ({
      ...against,
      candidates: shares.map((share) => ({
        ...against.candidates[0],
        atLevel: { share, sharedBy: undefined },
      })),
    });
    await render(listing(0.6, 0.35));
    expect(mockShares).not.toHaveBeenCalled();
    await render(listing(0.6, 0.25));
    expect(shown()).toEqual(FROM_MAIA);
  });
});
