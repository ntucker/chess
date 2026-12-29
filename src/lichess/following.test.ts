import { afterEach, describe, expect, it } from '@jest/globals';

import { lichessFollowing } from './following';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const perf = (games: number, rating: number) => ({ games, rating, rd: 50, prog: 0 });

describe('lichessFollowing', () => {
  it("lists the token's own players by name, each with the rating of the pace they play most", async () => {
    let asked: RequestInit | undefined;
    const lines = [
      { id: 'zoe', username: 'Zoe', perfs: { bullet: perf(900, 2100), puzzle: perf(50, 2500) } },
      { id: 'gone', username: 'Gone', disabled: true },
      { id: 'akeem', username: 'akeem', perfs: { blitz: perf(90, 1601), rapid: perf(137, 1650) } },
      { id: 'bea', username: 'Bea', perfs: { classical: perf(0, 1500) } },
    ];
    globalThis.fetch = async (_url, init) => {
      asked = init;
      const text = `${lines.map((line) => JSON.stringify(line)).join('\n')}\n\n`;
      return { ok: true, status: 200, text: async () => text } as Response;
    };
    expect(await lichessFollowing('lip_token')).toEqual([
      { name: 'akeem', rating: 1650 },
      { name: 'Bea', rating: undefined },
      { name: 'Zoe', rating: undefined },
    ]);
    expect(asked?.headers).toMatchObject({ Authorization: 'Bearer lip_token' });
  });
});
