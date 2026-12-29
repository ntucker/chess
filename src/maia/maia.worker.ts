/// <reference lib="webworker" />
import { type PositionReading, readPosition } from './maia';
import { type RunNetwork, startNetwork } from './network';
import networkWasm from './network.wasm';

// Runs outside Metro's bundles: `yarn maia-workers` packs it with all it imports into
// one script, assets/maia/maia.worker.js.txt, which scriptWorker.ts starts.

/** Hands over the .bin file of `network`, or asks what it makes of the position after `line`. */
export type MaiaRequest = { readonly id: number; readonly network: string } & (
  { readonly file: ArrayBuffer } | { readonly line: readonly string[] }
);

export type MaiaAnswer = { readonly loaded: true } | { readonly reading: PositionReading };
/** What came of request `id`, or why nothing did. */
export type MaiaResponse = { readonly id: number } & (MaiaAnswer | { readonly error: string });

const compiled = new WebAssembly.Module(networkWasm);
const networks = new Map<string, RunNetwork>();

function answer(request: MaiaRequest): MaiaAnswer {
  if ('file' in request) {
    networks.set(request.network, startNetwork(compiled, request.file));
    return { loaded: true };
  }
  const run = networks.get(request.network);
  if (!run) throw new Error(`The network ${request.network} isn't loaded`);
  return { reading: readPosition(run, request.line) };
}

self.onmessage = ({ data }: MessageEvent<MaiaRequest>) => {
  const respond = (response: MaiaResponse) => self.postMessage(response);
  try {
    respond({ id: data.id, ...answer(data) });
  } catch (error) {
    respond({ id: data.id, error: String(error) });
  }
};
