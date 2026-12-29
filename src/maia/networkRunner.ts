import { loadOnce } from './loadOnce';
import type { PositionReading } from './maia';
import type { MaiaAnswer, MaiaRequest, MaiaResponse } from './maia.worker';
import type { NetworkSource } from './models';

/** One worker that runs Maia's networks (maia.worker.ts), wherever it is. */
export interface NetworkRunner {
  /** What `network` makes of the position after `line`. It is sent the network's file once. */
  read(network: NetworkSource, line: readonly string[]): Promise<PositionReading>;
  /** Hands over what the worker answers. */
  answered(response: MaiaResponse): void;
  /** The worker is gone: everything asked of it, now or later, fails with `error`. */
  stop(error: Error): void;
}

/** A request to the worker that has no answer yet. */
interface Pending {
  resolve(answer: MaiaAnswer): void;
  reject(error: Error): void;
}

/** Counted across workers, so that a late answer of one can't be taken for another's. */
let nextId = 0;

/** A worker's runner, which sends it requests through `post`. */
export function networkRunner(post: (request: MaiaRequest) => void): NetworkRunner {
  const pending = new Map<number, Pending>();
  /** How to fail each `read` in hand, wherever it is: its network's file may still be on its way. */
  const reads = new Set<(error: Error) => void>();
  let stopped: Error | undefined;
  const ask = (send: (id: number) => void) =>
    new Promise<MaiaAnswer>((resolve, reject) => {
      // Its network's file came after the worker went.
      if (stopped) return reject(stopped);
      const id = nextId++;
      // First, so that one that couldn't be sent isn't kept. Its answer comes later.
      send(id);
      pending.set(id, { resolve, reject });
    });
  const load = loadOnce(
    async ({ id: network, read }: NetworkSource) => {
      const file = await read();
      await ask((id) => post({ id, network, file }));
    },
    ({ id }) => id,
  );
  const loadAndAsk: NetworkRunner['read'] = async (network, line) => {
    await load(network);
    const answer = await ask((id) => post({ id, network: network.id, line }));
    if ('reading' in answer) return answer.reading;
    throw new Error("Maia's worker answered another question");
  };
  return {
    read: (network, line) =>
      new Promise((resolve, reject) => {
        if (stopped) return reject(stopped);
        reads.add(reject);
        loadAndAsk(network, line)
          .then(resolve, reject)
          .finally(() => reads.delete(reject));
      }),
    answered(response) {
      const request = pending.get(response.id);
      pending.delete(response.id);
      if ('error' in response) request?.reject(new Error(response.error));
      else request?.resolve(response);
    },
    stop(error) {
      stopped = error;
      for (const fail of reads) fail(error);
      reads.clear();
      pending.clear();
    },
  };
}
