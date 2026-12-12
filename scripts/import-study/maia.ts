/**
 * Maia in Node, for the finder host's Maia runs and estimates (./finderHost.ts):
 * the network the app ships. `nodeMaiaShares` runs it on this thread;
 * `maiaThreads` runs it on worker threads side by side, since a rerun that
 * reads every other answer from its files spends most of its time here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

import type { Uci } from '@/lesson/lesson';
import { moveShares, prepareInput } from '@/maia/maia';
import { forward, parseNetwork } from '@/maia/network';
import type { MaiaRating } from '@/maia/ratings';

const ROOT = join(__dirname, '../..');

const networkFile = (rating: MaiaRating) => join(ROOT, `assets/maia/maia-${rating}.bin`);

/** Maia `rating`'s shares (`moveShares`) after a line of UCI moves from the starting position. */
export function nodeMaiaShares(rating: MaiaRating): (line: readonly Uci[]) => Record<Uci, number> {
  return (line) => {
    const { pos, planes } = prepareInput(line);
    return moveShares(pos, forward(network(rating), planes).policy);
  };
}

/** Each rating's network, read the first time a position asks for it. */
const networks = new Map<MaiaRating, ReturnType<typeof parseNetwork>>();
function network(rating: MaiaRating) {
  let parsed = networks.get(rating);
  if (!parsed) {
    parsed = parseNetwork(readFileSync(networkFile(rating)));
    networks.set(rating, parsed);
  }
  return parsed;
}

/** Maia on worker threads (`maiaThreads`). */
export interface MaiaThreads {
  /** Maia `rating`'s shares after `line`, as `nodeMaiaShares` gives them. */
  readonly shares: (rating: MaiaRating, line: readonly Uci[]) => Promise<Record<Uci, number>>;
  readonly stop: () => void;
}

/**
 * A thread's code: it reads each rating's network the first time it is
 * asked, and answers input planes with the policy, as `forward` gives it.
 */
const MAIA_THREAD = `
const { readFileSync } = require('node:fs');
const { parentPort, workerData } = require('node:worker_threads');
const { forward, parseNetwork } = require(workerData.network);
const networks = new Map();
parentPort.on('message', ({ file, planes }) => {
  let network = networks.get(file);
  if (!network) networks.set(file, (network = parseNetwork(readFileSync(file))));
  const { policy } = forward(network, planes);
  parentPort.postMessage(policy, [policy.buffer]);
});
`;

/**
 * Maia on `threads` worker threads, each working out one position at a
 * time, first asked first served. Each line is worked out once a run: a line
 * asked again (by another band at the same rating, or by a scout) gets its
 * first answer. The answers are the same as on this thread: the same code, on
 * the same input.
 */
export function maiaThreads(threads: number): MaiaThreads {
  const workers = Array.from(
    { length: threads },
    () =>
      new Worker(MAIA_THREAD, {
        eval: true,
        workerData: { network: join(ROOT, 'src/maia/network.ts') },
      }),
  );
  const free = [...workers];
  const waiting: ((worker: Worker) => void)[] = [];
  const release = (worker: Worker) => {
    const next = waiting.shift();
    if (next) next(worker);
    else free.push(worker);
  };
  const policyOf = async (file: string, planes: Float32Array): Promise<Float32Array> => {
    const worker = free.pop() ?? (await new Promise<Worker>((resolve) => waiting.push(resolve)));
    // A thread that fails ends the run, so it never goes back to the pool.
    const policy = await new Promise<Float32Array>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.postMessage({ file, planes });
    });
    worker.removeAllListeners('error');
    release(worker);
    return policy;
  };
  const asked = new Map<string, Promise<Record<Uci, number>>>();
  return {
    shares(rating, line) {
      const id = `${rating} ${line.join(' ')}`;
      let shares = asked.get(id);
      if (!shares) {
        const { pos, planes } = prepareInput(line);
        shares = policyOf(networkFile(rating), planes).then((policy) => moveShares(pos, policy));
        asked.set(id, shares);
      }
      return shares;
    },
    stop() {
      for (const worker of workers) void worker.terminate();
    },
  };
}
