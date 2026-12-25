import { describe, expect, it, jest } from '@jest/globals';

import { lineKeys } from '@/lesson/select';

import {
  LANE_SETTLE_MS,
  pacedExplorer,
  recordedCounts,
  REQUEST_INTERVAL_MS,
  Superseded,
} from './explorer';

const [START] = lineKeys([]);
/** After 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6, where White may castle. */
const CASTLES = lineKeys(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6']).at(-1)!;

const answer = (status: number, body: object = {}) =>
  ({ status, ok: status < 400, json: async () => body }) as Response;

const BODY = {
  white: 10,
  draws: 5,
  black: 5,
  moves: [{ uci: 'e2e4', white: 6, draws: 2, black: 2 }],
};

describe('pacedExplorer', () => {
  it("counts each move's games and the position's, sending the token", async () => {
    const asked: RequestInit[] = [];
    const ask = pacedExplorer({
      fetch: async (_url, init) => {
        asked.push(init!);
        return answer(200, BODY);
      },
      sleep: async () => {},
    });
    expect(await ask(START, 1400, 'lip_token')).toEqual({ counts: { e2e4: 10 }, total: 20 });
    expect(asked[0].headers).toEqual({ Authorization: 'Bearer lip_token' });
  });

  it('sends one request at a time at its pace, however many ask at once', async () => {
    const waits: number[] = [];
    const ask = pacedExplorer({
      fetch: async () => answer(200, BODY),
      sleep: async (ms) => void waits.push(ms),
    });
    await Promise.all([ask(START, 1400), ask(START, 1600), ask(START, 1800)]);
    // The first goes at once; each later one waits its turn after the one before.
    expect(waits[0]).toBeLessThanOrEqual(0);
    expect(waits[1]).toBeGreaterThan(REQUEST_INTERVAL_MS - 100);
    expect(waits[2]).toBeGreaterThan(2 * REQUEST_INTERVAL_MS - 100);
  });

  it('sends a request only once the one before is answered', async () => {
    const answers: (() => void)[] = [];
    const ask = pacedExplorer({
      fetch: () =>
        new Promise<Response>((resolve) => answers.push(() => resolve(answer(200, BODY)))),
      sleep: async () => {},
    });
    const first = ask(START, 1400);
    const second = ask(START, 1600);
    await new Promise((resolve) => setTimeout(resolve));
    expect(answers).toHaveLength(1);
    answers[0]();
    await first;
    await new Promise((resolve) => setTimeout(resolve));
    expect(answers).toHaveLength(2);
    answers[1]();
    expect((await second).total).toBe(20);
  });

  it('holds every caller a minute after a 429, those already waiting too, then asks again', async () => {
    jest.useFakeTimers();
    try {
      const statuses = [429, 200, 200];
      const sent: number[] = [];
      const start = Date.now();
      const ask = pacedExplorer({
        fetch: async () => {
          sent.push(Date.now() - start);
          return answer(statuses.shift()!, BODY);
        },
      });
      const first = ask(START, 1400);
      // Waiting for its turn, 2.5 s on, when the 429 comes.
      const second = ask(START, 1600);
      await jest.advanceTimersByTimeAsync(70_000);
      expect([(await first).total, (await second).total]).toEqual([20, 20]);
      expect(sent).toEqual([0, 60_000, 60_000 + REQUEST_INTERVAL_MS]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("drops a lane's waiting question for a newer one, which takes its turn", async () => {
    const answers: (() => void)[] = [];
    const sent: string[] = [];
    const waits: number[] = [];
    const ask = pacedExplorer({
      fetch: (url) =>
        new Promise<Response>((resolve) => {
          sent.push(new URL(String(url)).searchParams.get('ratings')!);
          answers.push(() => resolve(answer(200, BODY)));
        }),
      sleep: async (ms) => void waits.push(ms),
    });
    const first = ask(START, 1400, undefined, 'board');
    await new Promise((resolve) => setTimeout(resolve));
    // Asked while the first waits for its answer: the board stepped on twice.
    const skipped = ask(START, 1600, undefined, 'board');
    const last = ask(START, 1800, undefined, 'board');
    // Another lane's question, or one in none, is never dropped.
    const other = ask(START, 1200);
    answers[0]();
    await first;
    await expect(skipped).rejects.toBeInstanceOf(Superseded);
    await new Promise((resolve) => setTimeout(resolve));
    answers[1]();
    await last;
    await new Promise((resolve) => setTimeout(resolve));
    answers[2]();
    await other;
    expect(sent).toEqual(['1400', '1800', '1200']);
    // The first waits for the board to settle; the dropped question took no turn, so the
    // newer one goes one interval after the first.
    expect(waits[0]).toBeGreaterThan(LANE_SETTLE_MS - 100);
    // (waits[1] is the dropped one's, which found at its turn that it was replaced.)
    expect(waits[2] - waits[0]).toBeGreaterThan(REQUEST_INTERVAL_MS - 100);
    expect(waits[2] - waits[0]).toBeLessThanOrEqual(REQUEST_INTERVAL_MS);
  });

  it("sends only where a lane's questions settle, when nothing else is out", async () => {
    jest.useFakeTimers();
    try {
      const sent: string[] = [];
      const ask = pacedExplorer({
        fetch: async (url) => {
          sent.push(new URL(String(url)).searchParams.get('ratings')!);
          return answer(200, BODY);
        },
      });
      // A move, and the reply to it half a second later.
      const moved = expect(ask(START, 1400, undefined, 'board')).rejects.toBeInstanceOf(Superseded);
      await jest.advanceTimersByTimeAsync(500);
      const replied = ask(START, 1800, undefined, 'board');
      await jest.advanceTimersByTimeAsync(LANE_SETTLE_MS);
      await moved;
      expect((await replied).total).toBe(20);
      expect(sent).toEqual(['1800']);
    } finally {
      jest.useRealTimers();
    }
  });

  it("drops a lane's question that a newer one replaced while it waited out a 429", async () => {
    jest.useFakeTimers();
    try {
      const statuses = [429, 200];
      const sent: string[] = [];
      const ask = pacedExplorer({
        fetch: async (url) => {
          sent.push(new URL(String(url)).searchParams.get('ratings')!);
          return answer(statuses.shift()!, BODY);
        },
      });
      const refused = ask(START, 1400, undefined, 'board');
      const dropped = expect(refused).rejects.toBeInstanceOf(Superseded);
      await jest.advanceTimersByTimeAsync(1_000);
      // The board moves on during the minute's pause.
      const newer = ask(START, 1800, undefined, 'board');
      await jest.advanceTimersByTimeAsync(70_000);
      await dropped;
      expect((await newer).total).toBe(20);
      expect(sent).toEqual(['1400', '1800']);
    } finally {
      jest.useRealTimers();
    }
  });

  it('sends a question asked twice before its answer once, kept if either ask is in no lane', async () => {
    const sent: string[] = [];
    const ask = pacedExplorer({
      fetch: async (url) => {
        sent.push(new URL(String(url)).searchParams.get('ratings')!);
        return answer(200, BODY);
      },
      sleep: async () => {},
    });
    // The board and the finder ask about the same position, either one first; then the board moves on.
    const both = [
      ask(START, 1400, undefined, 'board'),
      ask(START, 1400),
      ask(START, 1600),
      ask(START, 1600, undefined, 'board'),
      ask(START, 1800, undefined, 'board'),
    ];
    expect((await Promise.all(both)).map(({ total }) => total)).toEqual([20, 20, 20, 20, 20]);
    expect(sent).toEqual(['1400', '1600', '1800']);
    // Once answered, it is asked anew.
    await ask(START, 1400);
    expect(sent).toHaveLength(4);
  });

  it('asks anew for a question its lane dropped', async () => {
    const ask = pacedExplorer({ fetch: async () => answer(200, BODY), sleep: async () => {} });
    const dropped = ask(START, 1400, undefined, 'board');
    const newer = ask(START, 1600, undefined, 'board');
    await expect(dropped).rejects.toBeInstanceOf(Superseded);
    expect((await ask(START, 1400)).total).toBe(20);
    await newer;
  });

  it('fails on any other refusal', async () => {
    const refusing = pacedExplorer({ fetch: async () => answer(401), sleep: async () => {} });
    await expect(refusing(START, 1400)).rejects.toThrow('Explorer answered 401');
  });
});

describe('recordedCounts', () => {
  it("writes lichess's castling (the king taking its rook) as lesson files do", () => {
    expect(recordedCounts(CASTLES, { e1h1: 7, d2d3: 3 })).toEqual({ e1g1: 7, d2d3: 3 });
  });
});
