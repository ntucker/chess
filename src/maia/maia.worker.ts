/// <reference lib="webworker" />
import { type PositionReading, readPosition } from './maia';
import { type RunNetwork, startNetwork } from './network';

// The web app starts it as Metro bundles it (runNetwork.web.ts). Android's web
// view starts it as `yarn maia-workers` packs it, assets/maia/maia.worker.js.txt
// (NetworkView.tsx).

/** Hands over the .bin file of a network and what runs it (`startNetwork`), or asks what it makes of the position after `line`. */
export type MaiaRequest =
  | {
      readonly network: string;
      readonly file: ArrayBuffer;
      readonly compiled: WebAssembly.Module;
    }
  | { readonly id: number; readonly network: string; readonly line: readonly string[] };

/** What the network made of the position request `id` asked about, or why it couldn't. */
export type MaiaResponse =
  | { readonly id: number; readonly reading: PositionReading }
  | { readonly id: number; readonly error: string };

/** The networks by name, or why one's file doesn't read, which only what asks for that one is told. */
const networks = new Map<string, RunNetwork | { readonly error: unknown }>();

function start(compiled: WebAssembly.Module, file: ArrayBuffer) {
  try {
    return startNetwork(compiled, file);
  } catch (error) {
    return { error };
  }
}

self.onmessage = ({ data }: MessageEvent<MaiaRequest>) => {
  if ('file' in data) {
    networks.set(data.network, start(data.compiled, data.file));
    return;
  }
  const { id, network, line } = data;
  const respond = (response: MaiaResponse) => self.postMessage(response);
  try {
    const run = networks.get(network);
    if (!run) throw new Error(`The network ${network} isn't loaded`);
    if ('error' in run) throw run.error;
    respond({ id, reading: readPosition(run, line) });
  } catch (error) {
    respond({ id, error: String(error) });
  }
};
