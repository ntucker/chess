import { assetUrl } from '@/files/assetUrl';
import { fetchOk } from '@/files/fetchOk';
import { explainLoadFailure } from '@/files/newVersion';

import { WORKER } from './files';
import type { PositionReading } from './maia';
import type { MaiaResponse } from './maia.worker';
import type { NetworkSource } from './models';
import { type NetworkRunner, networkRunner } from './networkRunner';
import { startScript } from './scriptWorker';

/** The Web Worker's runner, from its first use until it fails: the next use starts another. */
let running: Promise<NetworkRunner> | undefined;

async function start(): Promise<NetworkRunner> {
  const { worker, stop } = startScript(await (await fetchOk(assetUrl(WORKER))).text());
  const runner = networkRunner((request) =>
    worker.postMessage(request, 'file' in request ? [request.file] : []),
  );
  worker.onmessage = ({ data }: MessageEvent<MaiaResponse>) => runner.answered(data);
  worker.onerror = (event) => {
    stop();
    running = undefined;
    runner.stop(new Error(event.message || "Maia's worker stopped"));
  };
  return runner;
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
    if (!running) {
      running = start();
      running.catch(() => (running = undefined));
    }
    return await (await running).read(network, line);
  } catch (error) {
    throw await explainLoadFailure(error);
  }
}
