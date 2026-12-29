import { INPUT_PLANES, pad, PADDED } from '../network';

/** What the WebAssembly of scripts/maia/gradient.c exports. */
interface GradientExports {
  readonly memory: WebAssembly.Memory;
  weightsAt(): number;
  gradientAt(): number;
  weightCount(): number;
  planesAt(): number;
  slotsAt(): number;
  learn(legal: number): number;
}

/** Maia's network with the gradient of its weights: how each should change for it to find given moves likelier. */
export interface GradientNetwork {
  /** Every weight up to the end of the policy head, in the order of its file. Changing them changes the network. */
  readonly weights: Float32Array;
  /** The gradient of each weight, added up over the moves learned since it was last filled with 0. */
  readonly gradient: Float32Array;
  /**
   * Adds the gradient for the first of `slots`, the policy slots of a
   * position's legal moves, where `planes` is the network's input for it.
   * Returns how likely the network finds that move now, from 0 to 1.
   */
  learn(planes: Float32Array, slots: readonly number[]): number;
}

/** Starts the WebAssembly in `wasm` with all weights 0. */
export async function startGradient(wasm: BufferSource): Promise<GradientNetwork> {
  const { instance } = await WebAssembly.instantiate(wasm, { math: { exp: Math.exp } });
  const c = instance.exports as unknown as GradientExports;
  const { buffer } = c.memory;
  const count = c.weightCount();
  const planesIn = new Float32Array(buffer, c.planesAt(), INPUT_PLANES * PADDED);
  const slotsIn = new Int32Array(buffer, c.slotsAt());
  return {
    weights: new Float32Array(buffer, c.weightsAt(), count),
    gradient: new Float32Array(buffer, c.gradientAt(), count),
    learn(planes, slots) {
      planesIn.set(pad(planes, INPUT_PLANES));
      slotsIn.set(slots);
      return c.learn(slots.length);
    },
  };
}
