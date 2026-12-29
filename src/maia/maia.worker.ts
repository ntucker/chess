/// <reference lib="webworker" />
import { fetchOk } from '@/files/fetchOk';

import { loadOnce } from './loadOnce';
import { forward, type NetworkOutput, parseNetwork } from './network';

/** Asks for the network at `url`'s output for `planes`. */
export interface MaiaRequest {
  readonly id: number;
  readonly url: string;
  readonly planes: Float32Array;
}

export type MaiaResponse =
  | { readonly id: number; readonly output: NetworkOutput }
  | { readonly id: number; readonly error: string };

const loadNetwork = loadOnce(async (url: string) => {
  const response = await fetchOk(url);
  return parseNetwork(await response.arrayBuffer());
});

self.onmessage = async ({ data }: MessageEvent<MaiaRequest>) => {
  const { id, url, planes } = data;
  try {
    const output = forward(await loadNetwork(url), planes);
    const { policy, fingerprint, wdl } = output;
    const buffers = [policy.buffer, fingerprint.buffer, wdl?.buffer].filter((b) => b !== undefined);
    self.postMessage({ id, output } satisfies MaiaResponse, buffers);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    self.postMessage({ id, error: message } satisfies MaiaResponse);
  }
};
