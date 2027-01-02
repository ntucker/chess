import { afterEach, describe, expect, it } from '@jest/globals';

import { keyAfter } from '@/lesson/lesson.fixture';
import { positionHash } from '@/progress/progress';

import { type Ask, askGames, nextAsk, withPage } from './load';
import {
  MOST_GAMES,
  newProfile,
  PROFILE_PLIES,
  type ProfileGames,
  type SiteAccount,
} from './profile';

const ERIK = { site: 'lichess', name: 'erik' } as const;
const OPENED = 5000;

/** A game's PGN as both sites write it, Erik as White, started `at` (seconds since 1970). */
function pgn(at: number, tags: Record<string, string> = {}, moves = '1. e4 e5 2. Nf3 Nc6 *') {
  const [date, time] = new Date(at * 1000).toISOString().slice(0, 19).split('T');
  const all = {
    White: 'Erik',
    Black: 'Ned',
    UTCDate: date.replaceAll('-', '.'),
    UTCTime: time,
    TimeControl: '180+2',
    WhiteElo: '1437',
    ...tags,
  };
  const lines = Object.entries(all).map(([tag, value]) => `[${tag} "${value}"]`);
  return `[Event "Rated"]\n${lines.join('\n')}\n\n${moves}\n\n`;
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Answers each address by `answer`, recording what was asked. */
function serve(answer: (url: URL) => string | number) {
  const asked: URL[] = [];
  globalThis.fetch = async (url: RequestInfo | URL) => {
    asked.push(new URL(String(url)));
    const body = answer(asked.at(-1)!);
    return typeof body === 'number'
      ? new Response('', { status: body })
      : new Response(body, { status: 200 });
  };
  return asked;
}

/** Loads every page `id` is missing, as the app does, at `now`. */
async function load(id: SiteAccount, start: ProfileGames = newProfile(id), now = OPENED) {
  const asks: Ask[] = [];
  let profile = start;
  for (let ask = nextAsk(profile, now); ask; ask = nextAsk(profile, now)) {
    if (asks.push(ask) > 20) throw new Error('It never stops asking');
    profile = withPage(profile, ask, await askGames(id, ask), now);
  }
  return { profile, asks };
}

describe('loading from lichess', () => {
  /** lichess with games started at each of `times`, answering as its API does. */
  const lichess = (times: number[]) =>
    serve(({ searchParams }) => {
      const max = Number(searchParams.get('max'));
      const since = Number(searchParams.get('since') ?? 0);
      const until = Number(searchParams.get('until') ?? Infinity);
      const found = times.filter((at) => at * 1000 >= since && at * 1000 <= until);
      found.sort((a, b) => (searchParams.get('sort') === 'dateAsc' ? a - b : b - a));
      return found
        .slice(0, max)
        .map((at) => pgn(at))
        .join('');
    });
  const times = (count: number, from = 1) => Array.from({ length: count }, (_, n) => from + n);

  it('asks for a page at a time, newest first, until it has every game', async () => {
    const asked = lichess(times(250));
    const { profile } = await load(ERIK);
    expect(asked).toHaveLength(3);
    expect(asked[0].pathname).toBe('/api/games/user/erik');
    expect(asked[0].searchParams.get('perfType')).toBe('blitz,rapid,classical');
    expect(profile.games.map(({ at }) => at)).toEqual(times(250).reverse());
    expect(profile.complete).toBe(true);
  });

  it('stops at as many as wanted, and goes on from there when more are', async () => {
    lichess(times(1200));
    const { profile } = await load(ERIK);
    expect(profile.complete).toBe(false);
    const { length } = profile.games;
    expect(length).toBeGreaterThanOrEqual(500);
    expect(length).toBeLessThan(600);
    const more = await load(ERIK, { ...profile, wanted: 1000 });
    expect(more.profile.games.length).toBeGreaterThanOrEqual(1000);
    expect(new Set(more.profile.games.map(({ at }) => at)).size).toBe(more.profile.games.length);
  });

  it('looks for newer games once a visit, from the last one it has', async () => {
    lichess(times(3));
    const { profile } = await load(ERIK);
    lichess(times(253));
    expect(await load(ERIK, profile)).toEqual({ profile, asks: [] });
    const later = await load(ERIK, profile, OPENED + 1);
    expect(later.asks[0]).toEqual({ after: 3 });
    expect(later.profile.games.map(({ at }) => at)).toEqual(times(253).reverse());
  });

  it('keeps no more than the most, letting the oldest go as newer ones come', async () => {
    lichess([1]);
    const [game] = (await load(ERIK)).profile.games;
    const full: ProfileGames = {
      ...newProfile(ERIK),
      games: times(MOST_GAMES)
        .reverse()
        .map((at) => ({ ...game, at })),
      loaded: { from: 1, to: MOST_GAMES },
      complete: true,
      wanted: MOST_GAMES,
      checked: OPENED,
    };
    lichess(times(MOST_GAMES + 3));
    const { profile, asks } = await load(ERIK, full, OPENED + 1);
    expect(asks).toEqual([{ after: MOST_GAMES }]);
    expect(profile.games.map(({ at }) => at)).toEqual(times(MOST_GAMES, 4).reverse());
    expect(profile).toMatchObject({ loaded: { from: 4 }, complete: false });
  });

  it('knows a player with no games, and asks again on another visit', async () => {
    lichess([]);
    const { profile, asks } = await load(ERIK);
    expect(asks).toHaveLength(1);
    expect(profile).toMatchObject({ games: [], complete: true });
    lichess([7]);
    expect((await load(ERIK, profile, OPENED + 1)).profile.games).toHaveLength(1);
  });

  it('keeps what practising needs of a game that counts, and passes over the rest', async () => {
    const answers = [
      pgn(
        9,
        {
          Result: '1-0',
          Site: 'https://lichess.org/q7ZvsdUF',
          BlackElo: '1502',
          Opening: "King's Knight Opening",
        },
        '1. e4 e5 2. Nf3 1-0',
      ),
      pgn(8, { TimeControl: '60+0' }),
      pgn(7, { Variant: 'Atomic' }),
      pgn(6, { White: 'Anna' }),
      pgn(5, {}, '*'),
    ];
    serve(() => answers.join(''));
    const { games } = await askGames(ERIK, { before: undefined });
    expect(games).toEqual([
      {
        at: 9,
        site: 'lichess',
        speed: 'blitz',
        side: 'white',
        moves: ['e2e4', 'e7e5', 'g1f3'],
        later: [],
        movedIn: [positionHash(keyAfter()), expect.any(String)],
        rating: 1437,
        against: 1502,
        result: '1-0',
        opening: "King's Knight Opening",
        from: 'https://lichess.org/q7ZvsdUF',
      },
    ]);
  });
});

it("counts a long game's first moves only, and keeps the rest", async () => {
  // Both queen's knights out and back, 8 moves a round.
  const round = (n: number) =>
    `${n}. Nc3 Nc6 ${n + 1}. Nb1 Nb8 ${n + 2}. Na3 Na6 ${n + 3}. Nb1 Nb8`;
  serve(() => pgn(1, {}, `${[1, 5, 9, 13].map(round).join(' ')} *`));
  const [game] = (await askGames(ERIK, { before: undefined })).games;
  expect(game.moves).toHaveLength(PROFILE_PLIES);
  expect(game.later).toHaveLength(32 - PROFILE_PLIES);
  expect(game.movedIn).toHaveLength(PROFILE_PLIES / 2);
});

describe('loading from chess.com', () => {
  const HIM = { site: 'chess.com', name: 'erik' } as const;
  const API = 'https://api.chess.com/pub/player/erik/games';
  const day = (text: string) => Date.parse(`${text}T12:00:00Z`) / 1000;
  /** chess.com with a game on each of `days` (`2026-03-05`), but not the months `lost`. */
  function chesscom(days: string[], lost: string[] = [], failure = 404) {
    const months = [...new Set(days.map((date) => date.slice(0, 7).replace('-', '/')))].sort();
    return serve(({ href }) => {
      if (href.endsWith('/archives')) {
        return JSON.stringify({ archives: months.map((month) => `${API}/${month}`) });
      }
      const month = months.find((name) => href.includes(name))!;
      if (lost.includes(month)) return failure;
      const games = days.filter((date) => date.replace('-', '/').startsWith(month));
      return JSON.stringify({ games: games.map((date) => ({ pgn: pgn(day(date)) })) });
    });
  }
  const months = (asked: URL[]) =>
    asked.flatMap(({ href }) => (href.endsWith('/archives') ? [] : [href.slice(API.length + 1)]));

  it('reads a month at a time, the latest first', async () => {
    const asked = chesscom(['2025-11-03', '2026-03-05', '2026-03-09']);
    const { profile } = await load(HIM);
    expect(months(asked)).toEqual(['2026/03', '2025/11']);
    // The list of months only once.
    expect(asked).toHaveLength(3);
    expect(profile.games.map(({ at }) => at)).toEqual(
      ['2026-03-09', '2026-03-05', '2025-11-03'].map(day),
    );
    expect(profile.complete).toBe(true);
  });

  it('reads the latest month again on another visit, and the months since', async () => {
    chesscom(['2026-01-05', '2026-03-05']);
    const { profile } = await load(HIM);
    const asked = chesscom(['2026-01-05', '2026-03-05', '2026-03-30', '2026-05-01', '2026-06-01']);
    const later = await load(HIM, profile, OPENED + 1);
    expect(months(asked)).toEqual(['2026/03', '2026/05', '2026/06']);
    expect(later.profile.games).toHaveLength(5);
  });

  it('passes over a month chess.com has lost', async () => {
    chesscom(['2026-01-05', '2026-02-05', '2026-03-05'], ['2026/02']);
    expect((await load(HIM)).profile.games).toHaveLength(2);
  });

  it("stops at a month chess.com can't send now, rather than take it as read", async () => {
    chesscom(['2026-01-05', '2026-02-05'], ['2026/02'], 500);
    await expect(load(HIM)).rejects.toHaveProperty('status', 500);
  });
});
