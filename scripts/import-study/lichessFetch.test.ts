import { describe, expect, it, jest } from '@jest/globals';

import { lichessFetch } from './lichessFetch';

describe('lichessFetch', () => {
  const STUDY = 'https://lichess.org/api/study/8Uztu7Xx.pgn';

  /** `lichessFetch` over lichess answering `statuses` in turn, then 200, with the waits it took. */
  const lichess = (statuses: number[], answer429 = false) => {
    const waits: number[] = [];
    const get = (async () => new Response('', { status: statuses.shift() ?? 200 })) as typeof fetch;
    const sleep = async (ms: number) => void waits.push(ms);
    const ask = lichessFetch({ fetch: get, sleep, answer429 });
    return { ask, waits };
  };

  it('waits a minute after each 429 and asks again', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const { ask, waits } = lichess([429, 502, 429]);
    expect((await ask(STUDY)).status).toBe(200);
    expect(waits).toEqual([60_000, 10_000, 60_000]);
    expect(log).toHaveBeenCalledWith(`lichess answered 429 for ${STUDY}; asking again in 60 s`);
    log.mockRestore();
  });

  it('answers with the 429 once its retries are spent', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const { ask, waits } = lichess(Array<number>(6).fill(429));
    expect((await ask(STUDY)).status).toBe(429);
    expect(waits).toEqual(Array(5).fill(60_000));
    log.mockRestore();
  });

  it('answers with a 429 at once for a caller that pauses on it itself', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const { ask, waits } = lichess([429], true);
    expect((await ask(STUDY)).status).toBe(429);
    expect(waits).toEqual([]);
    log.mockRestore();
  });
});
