import {
  createWorkletRuntime,
  runOnRuntimeAsync,
  type WorkletRuntime,
} from 'react-native-worklets';

import { loadOnce } from './loadOnce';
import type { NetworkSource } from './models';
import { forward, type MaiaNetwork, type NetworkOutput, parseNetwork } from './network';

/**
 * Where the networks live on the background runtime, by id: each is parsed
 * there once and kept, so only a move's input and output cross threads.
 */
interface MaiaGlobal {
  maiaNetworks?: Record<string, MaiaNetwork | undefined>;
}

let runtime: WorkletRuntime | undefined;
const getRuntime = () => (runtime ??= createWorkletRuntime({ name: 'maia' }));

/** Reads a network's file into the background runtime. */
const loadNetwork = loadOnce(
  async ({ id, read }: NetworkSource) => {
    const file = await read();
    await runOnRuntimeAsync(
      getRuntime(),
      (name: string, bytes: ArrayBuffer) => {
        'worklet';
        ((globalThis as MaiaGlobal).maiaNetworks ??= {})[name] = parseNetwork(bytes);
      },
      id,
      file,
    );
  },
  ({ id }) => id,
);

/** `forward` for `network`, run on a background JavaScript runtime. */
export async function runNetwork(
  network: NetworkSource,
  planes: Float32Array,
): Promise<NetworkOutput> {
  await loadNetwork(network);
  return runOnRuntimeAsync(
    getRuntime(),
    (name: string, input: Float32Array) => {
      'worklet';
      const loaded = (globalThis as MaiaGlobal).maiaNetworks?.[name];
      if (!loaded) throw new Error(`The network ${name} isn't loaded`);
      return forward(loaded, input);
    },
    network.id,
    planes,
  );
}
