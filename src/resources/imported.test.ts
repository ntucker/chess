import { afterEach, describe, expect, it } from '@jest/globals';

import { getLichessGame, getLichessGames } from './imported';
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
