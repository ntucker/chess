import { assetBytes } from '@/files/assetBytes';
import { explainLoadFailure } from '@/files/newVersion';

import { NETWORK_WASM } from './files';
import { loadOnce } from './loadOnce';
import type { PositionReading } from './maia';
import type { MaiaRequest, MaiaResponse } from './maia.worker';
import type { NetworkSource } from './models';

/** The worker that runs the networks, and those it was sent. */
interface Runner {
  readonly post: (request: MaiaRequest, transfer?: Transferable[]) => void;
  /** Sends it a network's file, once. */
  readonly load: (network: NetworkSource) => Promise<void>;
}

const STOPPED = "Maia's worker stopped";

let runner: Runner | undefined;
let nextId = 0;
interface Pending {
  resolve(reading: PositionReading): void;
  reject(error: Error): void;
}
const pending = new Map<number, Pending>();

/** Fetches and compiles what runs every network (`startNetwork`), once. */
const compile = loadOnce<void, WebAssembly.Module>(async () =>
  WebAssembly.compile(await assetBytes(NETWORK_WASM)),
);

/** The runner, started on first use. */
function getRunner(): Runner {
  if (runner) return runner;
  const worker = new Worker(new URL('./maia.worker.ts', import.meta.url));
  worker.onmessage = ({ data }: MessageEvent<MaiaResponse>) => {
    const request = pending.get(data.id);
    pending.delete(data.id);
    if ('reading' in data) request?.resolve(data.reading);
    else request?.reject(new Error(data.error));
  };
  worker.onerror = (event) => {
    // A worker that fails to start or crashes answers nothing: fail every
    // request and start a new worker next time.
    const error = new Error(event.message || STOPPED);
    for (const request of pending.values()) request.reject(error);
    pending.clear();
    worker.terminate();
    runner = undefined;
  };
  const post: Runner['post'] = (request, transfer = []) => worker.postMessage(request, transfer);
  const load = loadOnce(
    async ({ id: network, read }: NetworkSource) => {
      const [file, compiled] = await Promise.all([read(), compile()]);
      post({ network, file, compiled }, [file]);
    },
    ({ id }) => id,
  );
  return (runner = { post, load });
}

/**
 * What `network` makes of the position after `line` (UCI moves from the
 * starting position), worked out in a Web Worker. Once a newer deploy has
 * removed the worker's file or the network's, it fails with a NewVersionError.
 */
export async function runNetwork(
  network: NetworkSource,
  line: readonly string[],
): Promise<PositionReading> {
  try {
    const started = getRunner();
    await started.load(network);
    // It may have stopped meanwhile, as when its own file is gone, and answers nothing then.
    if (runner !== started) throw new Error(STOPPED);
    return await new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      started.post({ id, network: network.id, line });
    });
  } catch (error) {
    throw await explainLoadFailure(error);
  }
}
