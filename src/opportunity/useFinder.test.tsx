import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Controller, DataProvider, getDefaultManagers, useController } from '@data-client/react';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';
import * as storage from '@/context/storage';
import type { Uci } from '@/lesson/lesson';
import * as load from '@/profile/load';
import {
  type AnalysisEngine,
  analysisKey,
  AnalysisManager,
  getAnalysis,
  PositionAnalysis,
} from '@/resources/analysis';
import { estimateKey, getMaiaShares } from '@/resources/maia';
import { game, NED, profileOf } from '@/profile/profile.fixture';
import { type ProfileGames, profileText } from '@/profile/profile';
import { getPerson } from '@/resources/profiles';
import { listing } from '@/review/review.fixture';
import type { Settings } from '@/settings/settings';

import { lineKeys } from '@/lesson/select';
import * as explorer from '@/resources/explorer';

import { LIVE_SETUP_SKETCHES } from './limits';
import * as setups from './setups';
import {
  type FinderAsk,
  type SetupMeasureRun,
  type SetupRun,
  useSetupFinder,
  useSetupMeasure,
} from './useFinder';

/** A search the estimate asked for: its position, whether it waits behind the others, and its own ranks if any. */
interface Watched {
  readonly line: string;
  readonly behind: boolean;
  readonly ranks?: number;
}
const watched = (
  line: readonly string[],
  options?: { readonly behind?: boolean; readonly ranks?: number },
): Watched => ({
  line: line.join(' '),
  behind: !!options?.behind,
  ...(options?.ranks && { ranks: options.ranks }),
});
// Every search the estimate asks Stockfish and Patricia for; none answers.
const mockWatched: Watched[] = [];
const mockPatricia: Watched[] = [];
jest.mock('@/stockfish/engine', () => ({
  widerRanks:
    jest.requireActual<typeof import('@/stockfish/engine')>('@/stockfish/engine').widerRanks,
  liteStockfish: {
    watch: (line: readonly string[], _watcher: unknown, options?: { behind?: boolean }) => {
      mockWatched.push(watched(line, options));
      return () => {};
    },
  },
}));
jest.mock('@/patricia/engine', () => ({
  CANDIDATE_NODES: 1_000_000,
  patricia: {
    watch: (line: readonly string[], _watcher: unknown, options?: { behind?: boolean }) => {
      mockPatricia.push(watched(line, options));
      return () => {};
    },
  },
}));
// Maia's shares: every position's first legal move is all it plays.
const mockShares = jest.fn(async (_rating: number, _line: readonly string[]) => ({ a7a6: 1 }));
jest.mock('@/maia/engine', () => ({
  maiaExpects: async (rating: number, line: readonly string[]) => ({
    shares: await mockShares(rating, line),
    fingerprint: new Float32Array(),
  }),
  maiaMove: jest.fn(),
  maiaEvaluation: jest.fn(),
}));
// The people the learner practises against, whose games a run may read.
let mockPeople: Settings['people'] = [];
jest.mock('@/settings/SettingsProvider', () => ({
  useSettings: () => ({ people: mockPeople }),
}));
const mockNeeds: boolean[] = [];
const mockNeedsPatricia: boolean[] = [];
jest.mock('@/engine/demand', () => ({
  useNeedsStockfish: (needed: boolean) => void mockNeeds.push(needed),
  useNeedsPatricia: (needed: boolean) => void mockNeedsPatricia.push(needed),
}));

/** The Stafford Gambit after 4...dxc6, White to move: the run's side, so searched for its top 5 (`LIVE_SETUP_LIMITS`). */
const STAFFORD: readonly Uci[] = ['e2e4', 'e7e5', 'g1f3', 'g8f6', 'f3e5', 'b8c6', 'e5c6', 'd7c6'];
const ASK: FinderAsk = { line: STAFFORD, side: 'white', source: { from: 'maia', rating: 1500 } };

let root: Root | undefined;
const controllers: Controller[] = [];
const runs: SetupRun[] = [];
const managers = () => [new AnalysisManager(), ...getDefaultManagers()];

function Finder({ ask }: { readonly ask: FinderAsk | undefined }) {
  controllers.push(useController());
  runs.push(useSetupFinder(ask));
  return null;
}

const render = (ask: FinderAsk | undefined, inFront = true) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <DataProvider managers={managers}>
        <InFront value={inFront}>
          <Finder ask={ask} />
        </InFront>
      </DataProvider>,
    );
  });

/** Stores `engine`'s final analysis after `line`, ranking `ranks` moves of its own where set, with `best` its one line. */
const analyse = (
  line: readonly Uci[],
  best: Uci,
  ranks?: number,
  engine: AnalysisEngine = 'stockfish',
) =>
  act(async () => {
    const args = { engine, moves: line.join(' '), ...(ranks && { ranks }) };
    controllers[0].set(PositionAnalysis, args, { ...args, ...listing([best, 0.6]) });
  });

/** Stores Stockfish's search of the sacrifices after `line`, which found none. */
const noSacrifices = (line: readonly Uci[]) =>
  act(async () => {
    const args = analysisKey({ engine: 'stockfish', ranks: 2, among: 'sacrifices' }, line);
    controllers[0].set(PositionAnalysis, args, { ...args, lines: [], depth: 0, final: true });
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  controllers.length = 0;
  mockWatched.length = 0;
  mockPatricia.length = 0;
  mockNeeds.length = 0;
  mockNeedsPatricia.length = 0;
  runs.length = 0;
  mockShares.mockClear();
  mockPeople = [];
  jest.restoreAllMocks();
});

describe('useSetupFinder', () => {
  it('works out and asks for nothing without an ask', async () => {
    await render(undefined);
    expect(runs.at(-1)).toEqual({ line: [], setups: [], running: false });
    expect(mockWatched).toEqual([]);
    expect(mockShares).not.toHaveBeenCalled();
    expect(mockNeeds.at(-1)).toBe(false);
  });

  it("searches where it opens behind the board's searches, then for its side's top 5 there, and asks Maia for the replies to Stockfish's move", async () => {
    await render(ASK);
    expect(runs.at(-1)!.running).toBe(true);
    expect(mockNeeds.at(-1)).toBe(true);
    expect(mockWatched).toEqual([watched(STAFFORD, { behind: true })]);
    expect(mockShares).not.toHaveBeenCalled();

    await analyse(STAFFORD, 'd2d3');
    expect(mockWatched).toContainEqual(watched(STAFFORD, { behind: true, ranks: 5 }));
    expect(mockShares).toHaveBeenCalledWith(1500, [...STAFFORD, 'd2d3']);
  });

  it('runs from the first render of an ask, so its list never shows nothing found', async () => {
    await render(undefined);
    const before = runs.length;
    await render(ASK);
    expect(runs.slice(before).map(({ running }) => running)).not.toContain(false);
  });

  it("asks Patricia for its top 5 where it opens, beside Stockfish's search", async () => {
    await render(ASK);
    expect(mockNeedsPatricia.at(-1)).toBe(true);
    expect(mockPatricia).toEqual([watched(STAFFORD, { behind: true, ranks: 5 })]);
    await analyse(STAFFORD, 'd2d3', 5, 'patricia');
    expect(mockNeedsPatricia.at(-1)).toBe(false);
  });

  it('searches the two best sacrifices where its side moves, once that position is sketched', async () => {
    await render(ASK);
    await analyse(STAFFORD, 'd2d3', 5);
    const sacrifices = watched(STAFFORD, { behind: true, ranks: 2 });
    expect(mockWatched).not.toContainEqual(sacrifices);
    await analyse(STAFFORD, 'd2d3');
    expect(mockWatched).toContainEqual(sacrifices);
  });

  it('asks for nothing behind another screen, and starts once its screen is in front', async () => {
    await render(ASK, false);
    // Still running: its walk has answers to ask for once it is in front.
    expect(runs.at(-1)!.running).toBe(true);
    expect(mockWatched).toEqual([]);
    expect(mockShares).not.toHaveBeenCalled();
    await render(ASK);
    expect(mockWatched).toEqual([watched(STAFFORD, { behind: true })]);
  });

  it('keeps its walk as it was behind another screen, while other screens change the store', async () => {
    const walks = jest.spyOn(setups, 'estimateSetups');
    await render(ASK);
    await analyse(STAFFORD, 'd2d3');
    const before = runs.at(-1)!;
    await render(ASK, false);
    const walked = walks.mock.calls.length;
    await analyse(STAFFORD, 'g1f3', 5);
    expect(walks.mock.calls.length).toBe(walked);
    expect(runs.at(-1)!.setups).toEqual(before.setups);
  });

  it('stops asking once the ask is gone', async () => {
    await render(ASK);
    await render(undefined);
    expect(runs.at(-1)).toEqual({ line: [], setups: [], running: false });
    expect(mockNeeds.at(-1)).toBe(false);
    await analyse(STAFFORD, 'd2d3');
    expect(mockShares).not.toHaveBeenCalled();
  });

  it('asks Maia for four positions at a time, and Stockfish for the first search only', async () => {
    const spot = (n: number) => ({ line: [...STAFFORD, `a${n}`], key: `k${n}` });
    jest.spyOn(setups, 'estimateSetups').mockReturnValue({
      setups: [],
      cut: false,
      requests: [
        ...[1, 2, 3, 4, 5, 6].map((n) => ({ kind: 'replies' as const, spot: spot(n) })),
        { kind: 'sketch', spot: spot(7) },
        { kind: 'full', spot: spot(8) },
      ],
    });
    await render(ASK);
    expect(mockShares.mock.calls.map(([, line]) => line.at(-1))).toEqual(['a1', 'a2', 'a3', 'a4']);
    expect(mockWatched).toEqual([{ line: spot(7).line.join(' '), behind: true }]);
  });

  it('leaves out an answer that failed, ends the run when only failed ones are left, and retries them', async () => {
    await render(ASK);
    await analyse(STAFFORD, 'd2d3', 5, 'patricia');
    await act(async () => {
      for (const search of ['stockfish', { engine: 'stockfish', ranks: 5 }] as const)
        controllers[0].setError(getAnalysis, search, STAFFORD, new Error('gave up'));
    });
    expect(runs.at(-1)).toMatchObject({ setups: [], running: false });
    expect(mockNeeds.at(-1)).toBe(false);
    // Retrying clears the error, and the search is asked for again.
    mockWatched.length = 0;
    await act(async () => runs.at(-1)!.retry!());
    expect(runs.at(-1)).toMatchObject({ running: true, retry: undefined });
    expect(mockWatched).toContainEqual(watched(STAFFORD, { behind: true }));

    // Maia's failure is left out and retried the same way.
    mockShares.mockImplementationOnce(() => new Promise(() => {}));
    await analyse(STAFFORD, 'd2d3');
    await analyse(STAFFORD, 'd2d3', 5);
    await noSacrifices(STAFFORD);
    expect(runs.at(-1)!.running).toBe(true);
    await act(async () => {
      controllers[0].setError(
        getMaiaShares,
        estimateKey(1500, [...STAFFORD, 'd2d3']),
        new Error('threw'),
      );
    });
    // 5.d3 enters a set-up candidate, whose own search is still asked for; once it fails too, the run ends.
    expect(runs.at(-1)!.running).toBe(true);
    await act(async () => {
      controllers[0].setError(
        getAnalysis,
        'stockfish',
        [...STAFFORD, 'd2d3'],
        new Error('gave up'),
      );
    });
    expect(runs.at(-1)!.running).toBe(false);
    mockShares.mockClear();
    await act(async () => runs.at(-1)!.retry!());
    expect(mockShares).toHaveBeenCalledWith(1500, [...STAFFORD, 'd2d3']);
  });

  it('searches deeper on request once a run stops at its budget, and starts a new ask afresh', async () => {
    const estimate = jest
      .spyOn(setups, 'estimateSetups')
      .mockReturnValue({ setups: [], requests: [], cut: true });
    const budget = () => estimate.mock.calls.at(-1)![0].limits?.sketches;
    await render(ASK);
    expect(budget()).toBe(LIVE_SETUP_SKETCHES);
    await act(async () => runs.at(-1)!.more!());
    expect(budget()).toBe(2 * LIVE_SETUP_SKETCHES);
    await render({ ...ASK, side: 'black' });
    expect(budget()).toBe(LIVE_SETUP_SKETCHES);
    estimate.mockReturnValue({ setups: [], requests: [], cut: false });
    await render(ASK);
    expect(runs.at(-1)!.more).toBeUndefined();
  });

  it("asks lichess's explorer for the replies when that is the run's source, never Maia", async () => {
    const counted = { counts: { a7a6: 900, h7h6: 100 }, total: 1000 };
    const asked: [number, string][] = [];
    jest.spyOn(explorer.getExplorerCounts, 'fetch').mockImplementation(async (at) => {
      asked.push([at.band, at.position]);
      return { ...at, ...counted };
    });
    await render({ ...ASK, source: { from: 'lichess', band: 1400 } });
    await analyse(STAFFORD, 'd2d3');
    expect(asked).toEqual([[1400, lineKeys([...STAFFORD, 'd2d3']).at(-1)]]);
    expect(mockShares).not.toHaveBeenCalled();
  });

  it("asks the band's Maia network where too few of lichess's games reach a position", async () => {
    jest.spyOn(explorer.getExplorerCounts, 'fetch').mockImplementation(async (at) => ({
      ...at,
      counts: { a7a6: 30 },
      total: 40,
    }));
    await render({ ...ASK, source: { from: 'lichess', band: 1400 } });
    await analyse(STAFFORD, 'd2d3');
    // 40 games are too few to judge: the 1400–1599 band's network, Maia 1500, stands in.
    await act(async () => {});
    expect(mockShares).toHaveBeenCalledWith(1500, [...STAFFORD, 'd2d3']);
  });

  it("reads the counts and the estimate the lesson list's questions brought, asking for neither again", async () => {
    const after = [...STAFFORD, 'd2d3'];
    const position = lineKeys(after).at(-1)!;
    const asks = jest.spyOn(explorer.getExplorerCounts, 'fetch');
    await render(undefined);
    await act(async () => {
      const at = explorer.countsKey(1400, position);
      const thin = { ...at, counts: { a7a6: 30 }, total: 40 };
      controllers[0].setResponse(explorer.getBoardCounts, at, thin);
      const key = estimateKey(1500, after);
      controllers[0].setResponse(getMaiaShares, key, { ...key, shares: { a7a6: 1 } });
    });
    await render({ ...ASK, source: { from: 'lichess', band: 1400 } });
    await analyse(STAFFORD, 'd2d3');
    expect(asks).not.toHaveBeenCalled();
    expect(mockShares).not.toHaveBeenCalledWith(1500, after);
  });
});

describe('useSetupMeasure', () => {
  const measures: SetupMeasureRun[] = [];
  function Measure({ ask }: { readonly ask: FinderAsk | undefined }) {
    controllers.push(useController());
    measures.push(useSetupMeasure(ask));
    return null;
  }
  const measure = (ask: FinderAsk | undefined, inFront = true) =>
    act(async () => {
      root ??= createRoot();
      root.render(
        <DataProvider managers={managers}>
          <InFront value={inFront}>
            <Measure ask={ask} />
          </InFront>
        </DataProvider>,
      );
    });
  afterEach(() => void (measures.length = 0));

  it('asks for nothing without an ask', async () => {
    await measure(undefined);
    expect(measures.at(-1)).toEqual({ whole: false, running: false });
    expect(mockWatched).toEqual([]);
  });

  it('searches the position nearest the set-up first, so its first lines show first', async () => {
    const spot = (plies: number) => ({ line: STAFFORD.slice(0, plies), key: `k${plies}` });
    jest.spyOn(setups, 'measureSetup').mockReturnValue({
      whole: false,
      requests: [
        { kind: 'sketch', spot: spot(7) },
        { kind: 'full', spot: spot(5) },
        { kind: 'full', spot: spot(6) },
      ],
    });
    await measure(ASK);
    expect(measures.at(-1)!.running).toBe(true);
    expect(mockWatched).toEqual([{ line: spot(5).line.join(' '), behind: true }]);
  });

  it('is not whole while a failed answer is left to retry, and is once none is missing', async () => {
    const spot = { line: STAFFORD, key: lineKeys(STAFFORD).at(-1)! };
    const walked = jest
      .spyOn(setups, 'measureSetup')
      .mockReturnValue({ whole: false, requests: [{ kind: 'full', spot }] });
    await measure(ASK);
    await act(async () => {
      controllers[0].setError(getAnalysis, 'stockfish', STAFFORD, new Error('gave up'));
    });
    expect(measures.at(-1)).toMatchObject({ whole: false, running: false });

    walked.mockReturnValue({ whole: true, requests: [] });
    await act(async () => measures.at(-1)!.retry!());
    expect(measures.at(-1)).toEqual({ whole: true, running: false });
  });

  it('stays whole once it is, asking for nothing, though an answer it read deepens', async () => {
    const spot = { line: STAFFORD, key: lineKeys(STAFFORD).at(-1)! };
    const walked = { lines: { replies: [] } };
    const walk = jest
      .spyOn(setups, 'measureSetup')
      .mockReturnValue({ walked, whole: true, requests: [] });
    await measure(ASK);
    const whole = { walked, whole: true, running: false };
    expect(measures.at(-1)).toEqual(whole);

    walk.mockReturnValue({ whole: false, requests: [{ kind: 'full', spot }] });
    const deepened = { lines: [], depth: 20, final: true };
    await act(async () => {
      controllers[0].setResponse(getAnalysis, 'stockfish', STAFFORD, deepened);
    });
    await measure({ ...ASK });
    expect(measures.at(-1)).toEqual(whole);
    expect(mockWatched).toEqual([]);

    // Asked again after it closed, it is measured anew.
    await measure(undefined);
    await measure(ASK);
    expect(measures.at(-1)).toMatchObject({ whole: false, running: true });
  });

  describe('against a person', () => {
    // Ned's one game, from the Stafford on.
    const sans = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5'];
    const theirs = profileOf(game('black', ...sans));
    /** Before any of his games came, and the page that brings them all. */
    const started = { ...theirs, games: [], loaded: { from: 0, to: 0 }, checked: Date.now() };
    const page = { games: theirs.games, covers: undefined, last: true };
    const ann = { site: 'lichess', name: 'Ann', level: 1900 } as const;
    const ned = { site: NED.site, name: NED.name, level: 1500 } as const;
    const store = (profile: ProfileGames) =>
      act(async () => {
        const id = { site: NED.site, name: NED.name };
        controllers[0].setResponse(getPerson, id, { ...id, accounts: [profile] });
      });
    /** Into 5.d3, which his game answers. */
    const line: Uci[] = [...STAFFORD, 'd2d3'];
    const measureNed = (inFront?: boolean) => measure({ ...ASK, line, source: NED }, inFront);
    const stopped = { whole: false, running: false };

    it('loads the games of theirs that are missing first, whoever is played now, and counts them', async () => {
      jest.spyOn(storage, 'readStorage').mockReturnValue(profileText(started));
      const loading = Promise.withResolvers<load.Page>();
      const asks = jest.spyOn(load, 'askGames').mockReturnValue(loading.promise);
      mockPeople = [ann, ned];
      await measure(undefined);
      await store(started);
      await measureNed();
      expect(measures.at(-1)).toMatchObject({ whole: false, running: true });
      await act(async () => loading.reject(new Error('offline')));
      expect(measures.at(-1)).toMatchObject({ ...stopped, retry: expect.any(Function) });
      expect(mockWatched).toEqual([]);

      const again = Promise.withResolvers<load.Page>();
      asks.mockReturnValue(again.promise);
      await act(async () => measures.at(-1)!.retry!());
      expect(measures.at(-1)).toMatchObject({ whole: false, running: true });
      expect(mockWatched).toEqual([]);

      await act(async () => again.resolve(page));
      expect(asks).toHaveBeenLastCalledWith({ site: 'lichess', name: 'Ned' }, expect.anything());
      expect(mockWatched).not.toEqual([]);
      expect(mockShares).not.toHaveBeenCalledWith(NED.rating, line);
    });

    it('loads none behind another screen, nor newer ones once it has as many as wanted', async () => {
      const asks = jest.spyOn(load, 'askGames').mockRejectedValue(new Error('offline'));
      const onDevice = jest.spyOn(storage, 'readStorage');
      const keep = (profile: ProfileGames) => {
        onDevice.mockReturnValue(profileText(profile));
        return store(profile);
      };
      const enough = { ...theirs, complete: true, loaded: { from: 0, to: 0 } };
      mockPeople = [ned];
      await measure(undefined);
      await keep(started);
      await measureNed(false);
      await keep(enough);
      await measureNed();
      expect(measures.at(-1)!.running).toBe(true);
      expect(asks).not.toHaveBeenCalled();
    });

    it("waits for its screen to be in front again where games came behind it, as the walk doesn't see them there", async () => {
      const walks = jest
        .spyOn(setups, 'measureSetup')
        .mockReturnValue({ whole: true, requests: [] });
      jest.spyOn(storage, 'readStorage').mockReturnValue(profileText(started));
      const loading = Promise.withResolvers<load.Page>();
      const asks = jest.spyOn(load, 'askGames').mockReturnValue(loading.promise);
      mockPeople = [ned];
      await measure(undefined);
      await store(started);
      await measureNed();
      expect(asks).toHaveBeenCalledTimes(1);
      await measureNed(false);
      await act(async () => loading.resolve(page));
      expect(measures.at(-1)).toEqual(stopped);
      expect(walks).not.toHaveBeenCalled();

      await measureNed();
      expect(measures.at(-1)).toEqual({ whole: true, running: false });
      const { answers } = walks.mock.lastCall![0];
      const at = { line, key: lineKeys(line).at(-1)! };
      expect(answers.replies(at)).toMatchObject({ ofGames: 1 });
    });

    it('stops once they are removed, and asks for no games of theirs, which would keep them again', async () => {
      mockPeople = [ned];
      await measure(undefined);
      await store({ ...theirs, complete: true });
      await measureNed();
      expect(measures.at(-1)!.running).toBe(true);

      // Their games are still in the store, as where another tab removed them.
      mockPeople = [ann];
      await measureNed();
      expect(measures.at(-1)).toEqual(stopped);

      await act(async () => root?.unmount());
      root = undefined;
      const asks = jest.spyOn(getPerson, 'fetch');
      await measureNed();
      expect(measures.at(-1)).toEqual(stopped);
      expect(asks).not.toHaveBeenCalled();
    });

    it('stays whole though they are removed after', async () => {
      const walked = { lines: { replies: [] } };
      jest.spyOn(setups, 'measureSetup').mockReturnValue({ walked, whole: true, requests: [] });
      mockPeople = [ned];
      await measure(undefined);
      await store({ ...theirs, complete: true });
      await measureNed();
      mockPeople = [];
      await measureNed();
      expect(measures.at(-1)).toEqual({ walked, whole: true, running: false });
    });
  });
});
