import { afterEach, describe, expect, it } from '@jest/globals';

import { getChesscomGame, getChesscomGames, getLichessGame, getLichessGames } from './imported';
import { newController } from './testing';

const PGN = (white: string, black: string) =>
  `[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n\n1. e4 e5 1-0\n\n`;

/** lichess as the endpoints ask it: each address recorded, answered with `status` and `body`. */
let asked: { url: string; init?: RequestInit }[] = [];
function answer(status: number, body = '') {
  asked = [];
  globalThis.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
    asked.push({ url: String(url), init });
    return { ok: status < 400, status, text: async () => body } as Response;
  };
}
/** chess.com as the endpoints ask it: each address answered from `routes`, else 404. */
function serve(
  routes: Record<string, { status?: number; json?: unknown; text?: string; garbled?: boolean }>,
) {
  asked = [];
  globalThis.fetch = async (url: RequestInfo | URL) => {
    asked.push({ url: String(url) });
    const route = routes[String(url)];
    const status = route ? (route.status ?? 200) : 404;
    return {
      ok: status < 400,
      status,
      json: async () => {
        if (route?.garbled) throw new SyntaxError('Unexpected token <');
        return route?.json;
      },
      text: async () => route?.text ?? '',
    } as Response;
  };
}
const API = 'https://api.chess.com/pub/player/erik/games';
/** A chess.com month of `ids` (live games, oldest first), as its games' PGNs. */
const month = (...ids: number[]) => ({
  json: {
    games: ids.map((id) => ({
      pgn: `[Event "Live Chess"]\n[Link "https://www.chess.com/game/live/${id}"]\n[White "erik"]\n[Black "o${id}"]\n\n1. e4 *`,
    })),
  },
});
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('getLichessGame', () => {
  it("reads the game from lichess's PGN, asked with its opening and without clocks", async () => {
    answer(200, PGN('Lance5500', 'TryingHard87'));
    const game = await newController().fetch(getLichessGame, 'q7ZvsdUF');
    expect(game).toMatchObject({ moves: ['e2e4', 'e7e5'], result: '1-0' });
    const url = new URL(asked[0].url);
    expect(url.origin + url.pathname).toBe('https://lichess.org/game/export/q7ZvsdUF');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      opening: 'true',
      clocks: 'false',
      evals: 'false',
    });
    expect(asked[0].init?.headers).toEqual({ Accept: 'application/x-chess-pgn' });
  });

  it('says in one line why lichess gave no game', async () => {
    answer(404);
    await expect(newController().fetch(getLichessGame, 'q7ZvsdUF')).rejects.toThrow(
      'No lichess game with that link.',
    );
    answer(429);
    await expect(newController().fetch(getLichessGame, 'q7ZvsdUF')).rejects.toThrow(
      'lichess asked to wait a minute. Try again then.',
    );
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    // A browser can't read lichess's 404 for a game it lacks, so it fails like no answer.
    await expect(newController().fetch(getLichessGame, 'q7ZvsdUF')).rejects.toThrow(
      'No lichess game with that link, or lichess could not be reached.',
    );
  });
});

describe('getLichessGames', () => {
  it("reads a player's newest games, all of them", async () => {
    answer(200, PGN('erik', 'a') + PGN('b', 'erik'));
    const games = await newController().fetch(getLichessGames, 'erik');
    expect(games.map(({ players }) => players)).toEqual([
      { white: 'erik', black: 'a' },
      { white: 'b', black: 'erik' },
    ]);
    const url = new URL(asked[0].url);
    expect(url.pathname).toBe('/api/games/user/erik');
    expect(url.searchParams.get('max')).toBe('20');
  });

  it('keeps one answer for a name however it is typed', () => {
    expect(getLichessGames.key('Erik')).toBe(getLichessGames.key('erik'));
  });

  it('says when lichess has no player by the name', async () => {
    answer(404);
    await expect(newController().fetch(getLichessGames, 'nobody')).rejects.toThrow(
      'No lichess player by that name.',
    );
  });
});

describe('getChesscomGames', () => {
  it("reads a player's latest month newest first, and the month before when it is short", async () => {
    serve({
      [`${API}/archives`]: {
        json: { archives: [`${API}/2026/09`, `${API}/2026/10`, `${API}/2026/11`] },
      },
      [`${API}/2026/11`]: month(30, 31),
      [`${API}/2026/10`]: month(20, 21),
    });
    const games = await newController().fetch(getChesscomGames, 'Erik');
    expect(games.map(({ players }) => players.black)).toEqual(['o31', 'o30', 'o21', 'o20']);
    // The name in lower case, and no month before the one that fills the list.
    expect(asked.map(({ url }) => url)).toEqual([
      `${API}/archives`,
      `${API}/2026/11`,
      `${API}/2026/10`,
    ]);
    expect(getChesscomGames.key('Erik')).toBe(getChesscomGames.key('erik'));
  });

  it("reads a month's PGN when chess.com fails its games, and says when there is no player", async () => {
    serve({
      [`${API}/archives`]: { json: { archives: [`${API}/2026/11`] } },
      [`${API}/2026/11`]: { status: 404 },
      [`${API}/2026/11/pgn`]: {
        // chess.com writes a month's PGN newest first, the reverse of its JSON.
        text: month(41, 40)
          .json.games.map(({ pgn }) => pgn)
          .join('\n\n'),
      },
    });
    const games = await newController().fetch(getChesscomGames, 'erik');
    expect(games.map(({ from }) => from)).toEqual([
      'https://www.chess.com/game/live/41',
      'https://www.chess.com/game/live/40',
    ]);
    serve({});
    await expect(newController().fetch(getChesscomGames, 'erik')).rejects.toThrow(
      'No chess.com player by that name.',
    );
  });

  it('fails as it is when chess.com asks to wait, without asking again for the PGN', async () => {
    serve({
      [`${API}/archives`]: { json: { archives: [`${API}/2026/11`] } },
      [`${API}/2026/11`]: { status: 429 },
    });
    await expect(newController().fetch(getChesscomGames, 'erik')).rejects.toThrow(
      'chess.com asked to wait a minute. Try again then.',
    );
    expect(asked.map(({ url }) => url)).not.toContain(`${API}/2026/11/pgn`);
  });

  it("shows a heavy month's newest 50 games", async () => {
    serve({
      [`${API}/archives`]: { json: { archives: [`${API}/2026/11`] } },
      [`${API}/2026/11`]: month(...Array.from({ length: 60 }, (_, id) => id)),
    });
    const games = await newController().fetch(getChesscomGames, 'erik');
    expect(games).toHaveLength(50);
    expect(games[0].players.black).toBe('o59');
  });

  it('shows no games for a player with none', async () => {
    serve({ [`${API}/archives`]: { json: { archives: [] } } });
    expect(await newController().fetch(getChesscomGames, 'erik')).toEqual([]);
  });
});

describe('getChesscomGame', () => {
  const archives = { json: { archives: [`${API}/2026/09`, `${API}/2026/10`, `${API}/2026/11`] } };
  const lookup = (id: number) => ({
    game: { id: String(id), type: 'live' as const },
    player: 'erik',
  });

  it("finds a link's game in its player's months, newest first", async () => {
    serve({
      [`${API}/archives`]: archives,
      [`${API}/2026/11`]: month(30, 31),
      [`${API}/2026/10`]: month(20, 21),
    });
    const game = await newController().fetch(getChesscomGame, lookup(20));
    expect(game.players).toEqual({ white: 'erik', black: 'o20' });
    expect(asked).toHaveLength(3);
  });

  it('stops once a month holds only games after it, and says the player has no such game', async () => {
    serve({
      [`${API}/archives`]: archives,
      [`${API}/2026/11`]: month(30, 31),
      [`${API}/2026/10`]: month(20, 21),
    });
    await expect(newController().fetch(getChesscomGame, lookup(25))).rejects.toThrow(
      'erik has no chess.com game with that link in the last 12 months.',
    );
    // September is never read: October's games all came before the link's.
    expect(asked.map(({ url }) => url)).not.toContain(`${API}/2026/09`);
  });

  it("looks past a month chess.com can't send, and says so if the game isn't found", async () => {
    serve({
      [`${API}/archives`]: archives,
      [`${API}/2026/10`]: month(20, 21),
      [`${API}/2026/09`]: month(10, 11),
    });
    // November fails as JSON and as PGN; October still has the game.
    expect((await newController().fetch(getChesscomGame, lookup(20))).players.black).toBe('o20');
    await expect(newController().fetch(getChesscomGame, lookup(5))).rejects.toThrow(
      'erik has no chess.com game with that link in the months chess.com could send.',
    );
  });

  it("reads a month as PGN when its JSON doesn't parse, and fails as it is when asked to wait", async () => {
    serve({
      [`${API}/archives`]: archives,
      [`${API}/2026/11`]: { garbled: true },
      [`${API}/2026/11/pgn`]: { text: month(30).json.games[0].pgn },
    });
    expect((await newController().fetch(getChesscomGame, lookup(30))).players.black).toBe('o30');
    serve({ [`${API}/archives`]: archives, [`${API}/2026/11`]: { status: 429 } });
    await expect(newController().fetch(getChesscomGame, lookup(30))).rejects.toThrow(
      'chess.com asked to wait a minute. Try again then.',
    );
  });

  it('stops at the linked game when it has no moves, and says so', async () => {
    const empty = {
      json: {
        games: [{ pgn: '[Link "https://www.chess.com/game/live/30"]\n[White "erik"]\n\n*' }],
      },
    };
    serve({ [`${API}/archives`]: archives, [`${API}/2026/11`]: empty });
    await expect(newController().fetch(getChesscomGame, lookup(30))).rejects.toThrow(
      'That chess.com game has no moves.',
    );
    expect(asked).toHaveLength(2);
  });
});
