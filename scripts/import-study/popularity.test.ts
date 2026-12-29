import { describe, expect, it, jest } from '@jest/globals';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkLesson } from '@/lesson/check';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { keyAfter as key, SAMPLE } from '@/lesson/lesson.fixture';
import { RATING_BANDS } from '@/lichess/explorer';
import type { MoveCounts } from '@/opportunity/walk';

import { extractChapter } from './extract';
import { STUDY_PGN } from './fixture';
import { mergeChapters } from './merge';
import { markMistakes } from './mistakes';
import { storeDir } from './answerStore';
import {
  addPopularity,
  type Explorer,
  type ExplorerAnswer,
  EXPLORER_SETTINGS,
  lichessExplorer,
  recount,
  withEstimates,
  withEstimatesFrom,
} from './popularity';
import { type Chapter, parseStudy } from './study';

const chapters = parseStudy(STUDY_PGN, () => true);
const SOURCES = () => ({
  answered: { from: '2026-11-21', to: '2026-11-21' },
  unanswered: 0,
  maia: [1100, 1300, 1500, 1700, 1900],
});
/** Black's lesson from `chapters`, as the importer has it when popularity runs. */
const lessonOf = (chapters: readonly Chapter[]) =>
  markMistakes(
    mergeChapters(
      {
        id: 'test',
        title: 'Test',
        side: 'black',
        sources: SAMPLE.sources,
      },
      chapters,
      chapters.map((chapter) => extractChapter(chapter, 'black')),
    ),
  ).lesson;
const lesson = lessonOf(chapters);

const AFTER_C6 = key('e4', 'c6'); // White: d4 or Nc3
const AFTER_D5 = key('e4', 'c6', 'd4', 'd5'); // White: e5 or Nc3
const AFTER_E5 = key('e4', 'c6', 'd4', 'd5', 'e5'); // Black: Bf5 or c5
const AFTER_BF5 = key('e4', 'c6', 'd4', 'd5', 'e5', 'Bf5'); // White: Nf3 or g4
const AFTER_NF3 = key('e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3'); // Black: e6 or Qb6

const AFTER_NC3 = key('e4', 'c6', 'Nc3', 'd5'); // White's one reply: d4
const AFTER_E6 = key('e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6'); // White's one reply: Be2
const AFTER_QB6 = key('e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'Qb6'); // White's one reply: Nc3

describe('addPopularity', () => {
  it("asks about the opponent's positions, then the learner's with a choice, and skips bands too few games reach", async () => {
    const asked: [PositionKey, number][] = [];
    // The same counts in every band, but no 1000-rated game plays 4.Nf3 in this fake explorer.
    const counts: Record<PositionKey, MoveCounts> = {
      [key()]: { e2e4: 1000 },
      [AFTER_C6]: { d2d4: 500, b1c3: 50 },
      [AFTER_D5]: { e4e5: 400, b1c3: 30 },
      [AFTER_BF5]: { g1f3: 300, g2g4: 1 },
      [AFTER_E5]: { c8f5: 200, c6c5: 10 },
      [AFTER_NF3]: { e7e6: 90 },
    };
    const explorer: Explorer = async (at, band) => {
      asked.push([at, band]);
      return {
        counts: band === 1000 && at === AFTER_BF5 ? { g2g4: 1 } : (counts[at] ?? {}),
        total: 1000,
      };
    };
    const result = await addPopularity(lesson, explorer, SOURCES);

    expect([...new Set(asked.map(([at]) => at))]).toEqual([
      key(),
      AFTER_C6,
      AFTER_D5,
      AFTER_BF5,
      AFTER_E6,
      AFTER_QB6,
      AFTER_E5,
      AFTER_NF3,
    ]);
    const bandsAt = (at: PositionKey) => asked.filter(([it]) => it === at).map(([, band]) => band);
    expect(bandsAt(AFTER_NF3)).toEqual(RATING_BANDS.slice(1));
    // A position with one reply is asked about only where enough games can reach it to count.
    expect(bandsAt(AFTER_E6)).toEqual(RATING_BANDS.slice(1));
    expect(result.positions[AFTER_NC3]).toMatchObject({
      games: [0, 0, 0, 0, 0],
      moves: [{ uci: 'd2d4', games: [0, 0, 0, 0, 0] }],
    });
    expect(result.popularity).toEqual({
      ratingBands: RATING_BANDS,
      speeds: ['blitz', 'rapid', 'classical'],
      ...SOURCES(),
    });
    expect(result.positions[AFTER_NF3].moves.map((move) => [move.uci, move.games])).toEqual([
      ['e7e6', [0, 90, 90, 90, 90]],
      ['d8b6', [0, 0, 0, 0, 0]],
    ]);
    // The learner's position without a choice is not measured.
    expect(result.positions[key('e4')].moves[0].games).toBeUndefined();
  });

  it("keeps counts where it doesn't ask, and writes the games reaching each position it asks about", async () => {
    // Counts a find's path left on a position without a choice.
    const measured = {
      ...lesson,
      positions: {
        ...lesson.positions,
        [key('e4')]: {
          ...lesson.positions[key('e4')],
          moves: [{ ...lesson.positions[key('e4')].moves[0], games: [1, 2, 3, 4, 5] }],
          games: [2, 3, 4, 5, 6],
        },
      },
    };
    const explorer = async (): Promise<ExplorerAnswer> => ({
      counts: { e2e4: 900, d2d4: 500, b1c3: 5, c8f5: 20, c6c5: 10, g1f3: 30, e7e6: 9 },
      total: 1000,
    });
    const result = await addPopularity(measured, explorer, SOURCES);

    expect(result.positions[key('e4')]).toEqual(measured.positions[key('e4')]);
    expect(result.positions[AFTER_C6].games).toEqual([1000, 1000, 1000, 1000, 1000]);
    // Too few games reach 1.e4 to count: Maia's estimate stands in.
    expect(checkLesson(withEstimates(result, () => ({})))).toEqual(checkLesson(lesson));
  });

  it('asks about a position one move order reaches, though another counted 0 games', async () => {
    // Both chapters reach 3.Nc3 dxe4 4.Nxe4, where Black chooses; no game in the fake explorer plays 2.Nc3.
    const transposing = parseStudy(
      `[Event "🔵 01 Classical"]\n\n1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 (4... Nf6) *\n\n` +
        `[Event "🔵 02 Two Knights"]\n\n1. e4 c6 2. Nc3 d5 3. d4 *\n`,
      () => true,
    );
    const small = lessonOf(transposing);
    const asked: PositionKey[] = [];
    const explorer = async (at: PositionKey): Promise<ExplorerAnswer> => {
      asked.push(at);
      const counts: Record<PositionKey, MoveCounts> = {
        [key()]: { e2e4: 1000 },
        [AFTER_C6]: { d2d4: 10 },
      };
      return { counts: counts[at] ?? { c8f5: 5, g8f6: 5 }, total: 1000 };
    };
    await addPopularity(small, explorer, SOURCES);

    expect(
      asked.filter((at) => at === key('e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4')),
    ).toHaveLength(RATING_BANDS.length);
  });
  it('judges a position thin by the most games any one move order brings it', async () => {
    // 2.d4 and 2.Nc3 meet after 3.Nc3 / 3.d4, 60 games each: neither brings 100 to 4.Nxe4.
    const transposing = parseStudy(
      `[Event "🔵 01 Classical"]\n\n1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 *\n\n` +
        `[Event "🔵 02 Two Knights"]\n\n1. e4 c6 2. Nc3 d5 3. d4 *\n`,
      () => true,
    );
    const asked: PositionKey[] = [];
    const explorer = async (at: PositionKey): Promise<ExplorerAnswer> => {
      asked.push(at);
      const counts: Record<PositionKey, MoveCounts> = {
        [key()]: { e2e4: 1000 },
        [AFTER_C6]: { d2d4: 60, b1c3: 60 },
      };
      return { counts: counts[at] ?? { c3e4: 50 }, total: 1000 };
    };
    await addPopularity(lessonOf(transposing), explorer, SOURCES);

    expect(asked).toEqual([...RATING_BANDS.map(() => key()), ...RATING_BANDS.map(() => AFTER_C6)]);
  });
  it("doesn't ask about an opponent's position kept only where the line ends", async () => {
    const ended = lessonOf(
      parseStudy(`[Event "🔵 01 Classical"]\n\n1. e4 c6 2. d4 d5 *\n`, () => true),
    );
    const ending: Lesson = {
      ...ended,
      positions: { ...ended.positions, [AFTER_D5]: { ...ended.positions[AFTER_C6], moves: [] } },
    };
    const asked = new Set<PositionKey>();
    const explorer = async (at: PositionKey): Promise<ExplorerAnswer> => {
      asked.add(at);
      return { counts: { e2e4: 1000, d2d4: 1000 }, total: 1000 };
    };
    await addPopularity(ending, explorer, SOURCES);

    expect([...asked]).toEqual([key(), AFTER_C6]);
  });
});

describe('withEstimates', () => {
  const popular: Lesson = {
    ...lesson,
    popularity: {
      ratingBands: RATING_BANDS,
      speeds: ['blitz'],
      unanswered: 0,
      maia: [1100, 1300, 1500, 1700, 1900],
    },
    positions: {
      ...lesson.positions,
      // Fewer than 100 games of the 1200 band reach 1.e4 c6.
      [AFTER_C6]: { ...lesson.positions[AFTER_C6], games: [500, 50, 500, 500, 500] },
      // An estimate left from when too few reached it.
      [AFTER_D5]: {
        ...lesson.positions[AFTER_D5],
        games: [500, 500, 500, 500, 500],
        moves: lesson.positions[AFTER_D5].moves.map((move) => ({
          ...move,
          estimate: [0.5, 0.5, 0.5, 0.5, 0.5],
        })),
      },
    },
  };

  it("writes Maia's share of each move exactly where too few of some band's games reach it", () => {
    const asked: [readonly Uci[], number][] = [];
    const result = withEstimates(popular, (line, band) => {
      asked.push([line, band]);
      return { d2d4: 0.6234, b1c3: band / 10_000 };
    });

    expect(asked).toEqual(RATING_BANDS.map((band) => [['e2e4', 'c7c6'], band]));
    expect(result.positions[AFTER_C6].moves.map(({ uci, estimate }) => [uci, estimate])).toEqual([
      ['d2d4', [0.623, 0.623, 0.623, 0.623, 0.623]],
      ['b1c3', [0.1, 0.12, 0.14, 0.16, 0.18]],
    ]);
    expect(result.positions[AFTER_D5].moves.every(({ estimate }) => !estimate)).toBe(true);
  });

  it('takes shares answered in time as it takes them at once, a few at a time', async () => {
    const shares = (line: readonly Uci[], band: number) => ({ d2d4: band / 10_000 + line.length });
    let running = 0;
    let most = 0;
    const later = async (line: readonly Uci[], band: number) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      return shares(line, band);
    };
    expect(await withEstimatesFrom(popular, later, 2)).toEqual(withEstimates(popular, shares));
    // Five bands' questions, never more than two in hand.
    expect(most).toBe(2);
  });
});

describe('recount', () => {
  it('measures only the positions asked, from one answer per band', async () => {
    const asked: string[] = [];
    const counted = await recount(lesson, [AFTER_E5], async (key, band) => {
      asked.push(`${band}`);
      return { counts: { [lesson.positions[key].moves[0].uci]: band }, total: band * 2 };
    });
    expect(asked).toEqual(RATING_BANDS.map(String));
    expect(counted.positions[AFTER_E5].games).toEqual(RATING_BANDS.map((band) => band * 2));
    expect(counted.positions[AFTER_E5].moves[0].games).toEqual(RATING_BANDS);
    expect(counted.positions[AFTER_C6]).toBe(lesson.positions[AFTER_C6]);
  });
});

describe('lichessExplorer', () => {
  const answer = (status: number, body: unknown = {}) =>
    new Response(JSON.stringify(body), { status });
  /** A root of stores of its own. */
  const newRoot = () => mkdtempSync(join(tmpdir(), 'explorer-'));
  /** `root`'s explorer store holding `lines` (`[key, at, value]`), as a compacted store does. */
  const seeded = (root: string, lines: readonly unknown[], tail = '') => {
    const dir = storeDir('explorer', EXPLORER_SETTINGS, root);
    mkdirSync(dir, { recursive: true });
    // A run file, which a store reads whole; a shard is read by the keys it holds.
    writeFileSync(
      join(dir, 'run-seeded.jsonl'),
      lines.map((line) => `${JSON.stringify(line)}\n`).join('') + tail,
    );
    return root;
  };
  const at = (date: string) => () => `${date}T12:00:00.000Z`;
  const dated = (from: string, to: string) => ({ answered: { from, to }, unanswered: 0 });

  it('waits a minute after a 429 and says so, sends the token and its name, and answers from its cache after', async () => {
    const dir = newRoot();
    const replies = [
      answer(429),
      answer(200, { moves: [{ uci: 'e2e4', white: 5, draws: 1, black: 4 }] }),
    ];
    const requests: [URL, RequestInit | undefined][] = [];
    const waits: number[] = [];
    const fetch = (async (url: URL, init?: RequestInit) => {
      requests.push([url, init]);
      return replies.shift()!;
    }) as typeof globalThis.fetch;
    const sleep = async (ms: number) => void waits.push(ms);
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});

    const explorer = lichessExplorer({
      asks: 'missing',
      token: 'secret',
      root: dir,
      now: at('2026-11-21'),
      fetch,
      sleep,
    });
    expect((await explorer.ask(key(), 1400)).counts).toEqual({ e2e4: 10 });
    expect(explorer.sources()).toEqual(dated('2026-11-21', '2026-11-21'));
    const [wait, ...more] = waits.filter((ms) => ms > 0);
    expect(wait).toBeGreaterThan(59_000);
    expect(more).toEqual([]);
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^lichess answered 429 for https:\/\/explorer\.lichess\.ovh\//),
    );
    log.mockRestore();
    expect(requests[0][0].searchParams.get('ratings')).toBe('1400');
    expect(Object.fromEntries(new Headers(requests[0][1]?.headers))).toEqual({
      authorization: 'Bearer secret',
      'user-agent': 'opening-lesson-importer',
    });

    const resumed = lichessExplorer({
      asks: 'missing',
      root: dir,
      now: at('2026-12-01'),
      fetch,
      sleep,
    });
    // Before any answer, no date.
    expect(resumed.sources()).toEqual({ unanswered: 0 });
    expect((await resumed.ask(key(), 1400)).counts).toEqual({ e2e4: 10 });
    expect(requests).toHaveLength(2);
    // The answer keeps the date lichess gave it, not the rerun's.
    expect(resumed.sources()).toEqual(dated('2026-11-21', '2026-11-21'));
  });

  it.each([
    [
      'the network',
      () => {
        throw new TypeError('fetch failed');
      },
      'fetch failed',
    ],
    ["lichess's server", () => answer(502), 'Explorer answered 502'],
  ])(
    'asks again when %s fails, waiting longer each time, and gives up after about two minutes',
    async (_, fail, error) => {
      const dir = newRoot();
      const log = jest.spyOn(console, 'log').mockImplementation(() => {});
      let failures = 2;
      const fetch = (async () =>
        failures-- > 0
          ? fail()
          : answer(200, {
              moves: [{ uci: 'e2e4', white: 5, draws: 1, black: 4 }],
            })) as typeof globalThis.fetch;
      const waits: number[] = [];
      const sleep = async (ms: number) => void waits.push(ms);
      const open = () => lichessExplorer({ asks: 'missing', root: dir, fetch, sleep });

      expect((await open().ask(key(), 1400)).counts).toEqual({ e2e4: 10 });
      expect(waits.filter((ms) => ms > 0)).toEqual([5_000, 10_000]);

      failures = Infinity;
      waits.length = 0;
      await expect(open().ask(key(), 1600)).rejects.toThrow(error);
      const retries = waits.filter((ms) => ms > 0);
      expect(retries).toHaveLength(5);
      expect(retries.reduce((sum, ms) => sum + ms, 0)).toBeGreaterThan(120_000);
      log.mockRestore();
    },
  );

  it.each([
    [
      "a request lichess can't be sent, a bug rather than the network",
      () => {
        throw new TypeError('Failed to parse URL');
      },
      'Failed to parse URL',
    ],
    ['a refusal that is not a server failure', () => answer(501), 'Explorer answered 501'],
  ])('fails at once on %s', async (_, fail, error) => {
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    const fetch = (async () => fail()) as typeof globalThis.fetch;
    await expect(
      lichessExplorer({ asks: 'missing', root: newRoot(), fetch, sleep }).ask(key(), 1800),
    ).rejects.toThrow(error);
    expect(waits.filter((ms) => ms > 0)).toEqual([]);
  });

  it('asks lichess once about a position asked for again while it waits', async () => {
    let requests = 0;
    const fetch = (async () => {
      requests++;
      return answer(200, { moves: [{ uci: 'e2e4', white: 5, draws: 1, black: 4 }] });
    }) as typeof globalThis.fetch;
    const explorer = lichessExplorer({
      asks: 'missing',
      root: newRoot(),
      fetch,
      sleep: async () => {},
    });
    const [first, again] = await Promise.all([
      explorer.ask(key(), 1400),
      explorer.ask(key(), 1400),
    ]);
    expect(again).toEqual(first);
    expect(requests).toBe(1);
  });

  it('dates the counts by the earliest and the latest answer asked for', async () => {
    const dir = seeded(newRoot(), [
      [`1400 ${key()}`, '2026-11-21', { counts: { e2e4: 10 }, total: 10 }],
      [`1600 ${key()}`, '2026-11-19T08:00:00.000Z', { counts: { e2e4: 20 }, total: 20 }],
    ]);
    const explorer = lichessExplorer({
      asks: 'missing',
      root: dir,
      now: at('2026-12-01'),
      sleep: async () => {},
    });
    await explorer.ask(key(), 1600);
    expect(explorer.sources()).toEqual(dated('2026-11-19', '2026-11-19'));
    await explorer.ask(key(), 1400);
    await explorer.ask(key(), 1600);
    expect(explorer.sources()).toEqual(dated('2026-11-19', '2026-11-21'));
  });

  it("asks lichess nothing under asks: 'none', counting what the store lacks once as unanswered", async () => {
    const dir = seeded(newRoot(), [
      [`1400 ${key()}`, '2026-11-21', { counts: { e2e4: 10 }, total: 10 }],
    ]);
    const fetch = (async () => {
      throw new Error('asked lichess');
    }) as typeof globalThis.fetch;
    const explorer = lichessExplorer({ root: dir, asks: 'none', fetch });
    expect(await explorer.ask(key(), 1400)).toEqual({ counts: { e2e4: 10 }, total: 10 });
    expect(await explorer.ask(key(), 1600)).toEqual({ counts: {}, total: 0 });
    expect(await explorer.ask(key(), 1600)).toEqual({ counts: {}, total: 0 });
    expect(explorer.sources()).toEqual({ ...dated('2026-11-21', '2026-11-21'), unanswered: 1 });
  });

  it('asks again what lichess answered before askAgainBefore, once each, and resumes with the same time', async () => {
    const dir = seeded(newRoot(), [
      [`1400 ${key()}`, '2026-11-20', { counts: { e2e4: 10 }, total: 10 }],
      [`1600 ${key()}`, '2026-11-20', { counts: { e2e4: 20 }, total: 20 }],
    ]);
    let requests = 0;
    const fetch = (async () => {
      requests++;
      return answer(200, { moves: [{ uci: 'e2e4', white: 30, draws: 0, black: 0 }] });
    }) as typeof globalThis.fetch;
    const open = () =>
      lichessExplorer({
        root: dir,
        asks: 'missing',
        askAgainBefore: '2026-11-30T00:00:00.000Z',
        now: at('2026-12-01'),
        fetch,
        sleep: async () => {},
      });
    const recount = open();
    expect((await recount.ask(key(), 1400)).counts).toEqual({ e2e4: 30 });
    expect((await recount.ask(key(), 1400)).counts).toEqual({ e2e4: 30 });
    expect(requests).toBe(1);
    // A refresh that stopped here resumes: what it already asked stands.
    const resumed = open();
    expect((await resumed.ask(key(), 1400)).counts).toEqual({ e2e4: 30 });
    expect((await resumed.ask(key(), 1600)).counts).toEqual({ e2e4: 30 });
    expect(requests).toBe(2);
    const after = lichessExplorer({ root: dir, asks: 'none' });
    expect((await after.ask(key(), 1400)).counts).toEqual({ e2e4: 30 });
    expect(after.sources()).toEqual(dated('2026-12-01', '2026-12-01'));
  });

  it("leaves a scout's prefetched questions out of the sources", async () => {
    const dir = seeded(newRoot(), [
      [`1400 ${key()}`, '2026-11-21', { counts: { e2e4: 10 }, total: 10 }],
    ]);
    const explorer = lichessExplorer({ root: dir, asks: 'none' });
    expect(await explorer.prefetch(key(), 1400)).toEqual({ counts: { e2e4: 10 }, total: 10 });
    expect(await explorer.prefetch(key(), 1600)).toEqual({ counts: {}, total: 0 });
    expect(explorer.sources()).toEqual({ unanswered: 0 });
  });

  it('stores what a scout fetches, dating it only once the run asks for it', async () => {
    const fetch = (async () =>
      answer(200, {
        moves: [{ uci: 'e2e4', white: 5, draws: 0, black: 0 }],
      })) as typeof globalThis.fetch;
    const explorer = lichessExplorer({
      root: newRoot(),
      asks: 'missing',
      now: at('2026-12-01'),
      fetch,
      sleep: async () => {},
    });
    expect((await explorer.prefetch(key(), 1400)).counts).toEqual({ e2e4: 5 });
    expect(explorer.sources()).toEqual({ unanswered: 0 });
    expect((await explorer.ask(key(), 1400)).counts).toEqual({ e2e4: 5 });
    expect(explorer.sources()).toEqual(dated('2026-12-01', '2026-12-01'));
  });

  it('asks again for an answer whose cache line a stopped crawl cut short, and resumes after', async () => {
    const dir = seeded(
      newRoot(),
      [[`1400 ${key()}`, '2026-11-20', { counts: { e2e4: 10 }, total: 10 }]],
      `["1600 ${key()}","2026-11-20",{"co`,
    );
    let requests = 0;
    const fetch = (async () => {
      requests++;
      return answer(200, { moves: [{ uci: 'e2e4', white: 20, draws: 0, black: 0 }] });
    }) as typeof globalThis.fetch;
    const openExplorer = () =>
      lichessExplorer({ asks: 'missing', root: dir, fetch, sleep: async () => {} });
    const explorer = openExplorer();
    expect((await explorer.ask(key(), 1400)).counts).toEqual({ e2e4: 10 });
    expect((await explorer.ask(key(), 1600)).counts).toEqual({ e2e4: 20 });
    const resumed = openExplorer();
    expect((await resumed.ask(key(), 1400)).counts).toEqual({ e2e4: 10 });
    expect((await resumed.ask(key(), 1600)).counts).toEqual({ e2e4: 20 });
    expect(requests).toBe(1);
  });

  it("answers castling as the king's two-square move (e1g1), also from its cache", async () => {
    const dir = newRoot();
    let requests = 0;
    const fetch = (async () => {
      requests++;
      return answer(200, { moves: [{ uci: 'e1h1', white: 3, draws: 0, black: 2 }] });
    }) as typeof globalThis.fetch;
    const openExplorer = () =>
      lichessExplorer({ asks: 'missing', root: dir, fetch, sleep: async () => {} });
    const castles = key('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5');
    expect((await openExplorer().ask(castles, 1400)).counts).toEqual({ e1g1: 5 });
    expect((await openExplorer().ask(castles, 1400)).counts).toEqual({ e1g1: 5 });
    expect(requests).toBe(1);
  });
});
