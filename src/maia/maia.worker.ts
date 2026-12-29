/// <reference lib="webworker" />
import { forward, type MaiaNetwork, type NetworkOutput, parseNetwork } from './network';

/** Hands over the .bin file of a network, or asks for its output for `planes`. */
export type MaiaRequest =
  | { readonly network: string; readonly file: ArrayBuffer }
  | { readonly network: string; readonly id: number; readonly planes: Float32Array };

export interface MaiaResponse {
  readonly id: number;
  readonly output: NetworkOutput;
}

const networks = new Map<string, MaiaNetwork>();

self.onmessage = ({ data }: MessageEvent<MaiaRequest>) => {
  if ('file' in data) {
    networks.set(data.network, parseNetwork(data.file));
    return;
  }
  const { id, network, planes } = data;
  const loaded = networks.get(network);
  if (!loaded) throw new Error(`The network ${network} isn't loaded`);
  const output = forward(loaded, planes);
  const { policy, fingerprint, wdl } = output;
  const buffers = [policy.buffer, fingerprint.buffer, wdl?.buffer].filter((b) => b !== undefined);
  self.postMessage({ id, output } satisfies MaiaResponse, buffers);
};
