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
import { loadOnce } from '@/maia/loadOnce';
import { moveShares, prepareInput } from '@/maia/maia';
import { forward, parseNetwork } from '@/maia/network';
import type { MaiaRating } from '@/maia/ratings';
import { maiaReplies, type SourceReplies } from '@/opportunity/walk';

import { takeTurns } from './takeTurns';

const ROOT = join(__dirname, '../..');

const networkFile = (rating: MaiaRating) => join(ROOT, `assets/maia/maia-${rating}.bin`);

/** Maia `rating`'s shares (`moveShares`) after a line of UCI moves from the starting position. */
export function nodeMaiaShares(rating: MaiaRating): (line: readonly Uci[]) => Record<Uci, number> {
  return (line) => {
    const { pos, planes } = prepareInput(line);
    return moveShares(pos, forward(network(rating), planes).policy);
  };
}

/** Maia `rating`'s replies after a line from the start (`nodeMaiaShares`), as the finder's. */
export function maiaRepliesAt(rating: MaiaRating): (line: readonly Uci[]) => SourceReplies {
  const shares = nodeMaiaShares(rating);
  return (line) => maiaReplies(shares(line));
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
  /** Ends the threads, failing every request in hand and after. */
  readonly stop: () => void;
}

/**
 * A thread's code: it reads each rating's network the first time it is
 * asked, and answers input planes with the policy, as `forward` gives it.
 * It loads network.ts as it is: under tsx through tsx's loader, which threads
 * inherit; under jest through Node's own type stripping (Node 22.18 or later).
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
 * Maia on `threads` worker threads, started when first asked, each working
 * out one position at a time, first asked first served. Each line is worked
 * out once a run: a line asked again (by another band at the same rating, or
 * by a scout) gets its first answer. The answers are the same as on this
 * thread: the same code, on the same input.
 */
export function maiaThreads(threads: number): MaiaThreads {
  const workers: Worker[] = [];
  // Why Maia stopped working: the first error a thread met, a thread exiting, or `stop`. It fails
  // every request after it, so a failure whose caller drops it (a scout) still ends the run,
  // instead of leaving later requests waiting for that thread.
  let broken: Error | undefined;
  const failing = new Map<Worker, (error: Error) => void>();
  let turns: ReturnType<typeof takeTurns<Worker>> | undefined;
  /** Fails every request in hand and every request after it. */
  const fail = (error: Error) => {
    broken ??= error;
    for (const reject of failing.values()) reject(broken);
  };
  const startThreads = () => {
    for (let i = 0; i < threads; i++) {
      const worker = new Worker(MAIA_THREAD, {
        eval: true,
        workerData: { network: join(ROOT, 'src/maia/network.ts') },
      });
      worker.on('error', fail);
      // After an error, or when stopped, `broken` is already set and this changes nothing.
      worker.on('exit', () => fail(new Error('A Maia thread exited')));
      workers.push(worker);
    }
    return takeTurns(workers);
  };
  /** The threads' turns, starting the threads the first time. */
  const threadTurns = () => (turns ??= startThreads());
  const policyOf = async (file: string, planes: Float32Array): Promise<Float32Array> => {
    if (broken) throw broken;
    const worker = await new Promise<Worker>((resolve) => threadTurns().take(resolve));
    try {
      if (broken) throw broken;
      return await new Promise<Float32Array>((resolve, reject) => {
        failing.set(worker, reject);
        worker.once('message', resolve);
        // Handed over, not copied: `prepareInput` made the planes for this request alone.
        worker.postMessage({ file, planes }, [planes.buffer as ArrayBuffer]);
      });
    } finally {
      failing.delete(worker);
      threadTurns().give(worker);
    }
  };
  // Keyed by the rating and the moves, space-separated (no UCI move holds a space).
  const sharesById = loadOnce((id: string) => {
    const [rating, ...line] = id.split(' ');
    const { pos, planes } = prepareInput(line);
    return policyOf(networkFile(Number(rating) as MaiaRating), planes).then((policy) =>
      moveShares(pos, policy),
    );
  });
  return {
    shares: (rating, line) => sharesById([rating, ...line].join(' ')),
    stop() {
      fail(new Error('Maia was stopped'));
      for (const worker of workers) void worker.terminate();
    },
  };
}
