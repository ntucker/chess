/// <reference lib="webworker" />
import { forward, type MaiaNetwork, type NetworkOutput, parseNetwork } from './network';

/** Hands over the .bin file of a network, or asks for its output for `planes`. */
export type MaiaRequest =
  | { readonly network: string; readonly file: ArrayBuffer }
  | { readonly network: string; readonly id: number; readonly planes: Float32Array };

export type MaiaResponse =
  | { readonly id: number; readonly output: NetworkOutput }
  | { readonly id: number; readonly error: string };

/** The networks by name, or why one's file doesn't read, which only what asks for that one is told. */
const networks = new Map<string, MaiaNetwork | { readonly error: unknown }>();

function read(file: ArrayBuffer) {
  try {
    return parseNetwork(file);
  } catch (error) {
    return { error };
  }
}

self.onmessage = ({ data }: MessageEvent<MaiaRequest>) => {
  if ('file' in data) {
    networks.set(data.network, read(data.file));
    return;
  }
  const { id, network, planes } = data;
  try {
    const loaded = networks.get(network);
    if (!loaded) throw new Error(`The network ${network} isn't loaded`);
    if ('error' in loaded) throw loaded.error;
    const output = forward(loaded, planes);
    const { policy, fingerprint, wdl } = output;
    const buffers = [policy.buffer, fingerprint.buffer, wdl?.buffer].filter((b) => b !== undefined);
    self.postMessage({ id, output } satisfies MaiaResponse, buffers);
  } catch (error) {
    self.postMessage({ id, error: String(error) } satisfies MaiaResponse);
  }
};
