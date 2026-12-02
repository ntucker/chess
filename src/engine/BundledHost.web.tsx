import { assetUrl } from '@/files/assetUrl';
import { fetchOk } from '@/files/fetchOk';

import type { UciEngine } from './uciEngine';
import type { EngineFiles } from './worker';
import { useWorkerHost } from './workerHost.web';

/**
 * Runs an engine that ships with the app, from its `loader` and `wasm`
 * assets, in a Web Worker for as long as it's mounted, connected to `engine`.
 */
export function BundledHost({
  engine,
  loader,
  wasm,
}: {
  readonly engine: UciEngine;
  readonly loader: number;
  readonly wasm: number;
}) {
  useWorkerHost(engine, (signal) => loadBundled(loader, wasm, signal));
  return null;
}

/** The files of an engine that ships with the app: its `loader` and `wasm` assets. */
async function loadBundled(
  loader: number,
  wasm: number,
  signal: AbortSignal,
): Promise<EngineFiles> {
  const [source, binary] = await Promise.all([
    fetchOk(assetUrl(loader), { signal }).then((file) => file.text()),
    fetchOk(assetUrl(wasm), { signal }).then((file) => file.blob()),
  ]);
  return { loader: source, wasm: binary };
}
