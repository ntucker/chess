/**
 * Maia's neural network: the residual tower, convolutional policy head and
 * win/draw/loss value head of a Leela Chess Zero network. The tower and the
 * policy head run in WebAssembly (scripts/maia/network.c); this file reads
 * the weights from the files scripts/convert-maia.mjs writes, with batch norm
 * already folded in, and makes the rest of what the tower puts out.
 *
 * Activations are kept per channel on a 10x10 grid: the 8x8 board with a
 * border of zeros, so a 3x3 convolution needs no edge checks.
 *
 * It has no imports, so that Node can run it as it is (scripts/import-study/maia.ts).
 */
export const INPUT_PLANES = 112;
const POLICY_PLANES = 80;
/** How many numbers a padded plane has. */
export const PADDED = 100;

/** A convolution's or dense layer's weights and biases. */
interface Layer {
  /** [outputs][inputs][3][3] for a 3x3 convolution, [outputs][inputs] otherwise. */
  readonly weights: Float32Array;
  readonly biases: Float32Array; // [outputs]
}

/** Planes of 64 squares to padded planes of 100. */
export function pad(planes: Float32Array, count: number): Float32Array {
  const out = new Float32Array(count * PADDED);
  for (let p = 0; p < count; p++) {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        out[p * PADDED + (y + 1) * 10 + x + 1] = planes[p * 64 + y * 8 + x];
      }
    }
  }
  return out;
}

function unpad(planes: Float32Array, count: number): Float32Array {
  const out = new Float32Array(count * 64);
  for (let p = 0; p < count; p++) {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        out[p * 64 + y * 8 + x] = planes[p * PADDED + (y + 1) * 10 + x + 1];
      }
    }
  }
  return out;
}

function dense(input: Float32Array, { weights, biases }: Layer, relu: boolean) {
  const out = new Float32Array(biases.length);
  for (let o = 0; o < out.length; o++) {
    let v = biases[o];
    for (let i = 0; i < input.length; i++) v += weights[o * input.length + i] * input[i];
    out[o] = relu && v < 0 ? 0 : v;
  }
  return out;
}

/**
 * A 1x1 convolution with ReLU, from padded planes to unpadded planes: each
 * output square is a weighted sum of the input channels on that square.
 */
function pointwise(input: Float32Array, inputs: number, conv: Layer): Float32Array {
  const outputs = conv.biases.length;
  const out = new Float32Array(outputs * 64);
  for (let o = 0; o < outputs; o++) {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        let v = conv.biases[o];
        for (let i = 0; i < inputs; i++) {
          v += conv.weights[o * inputs + i] * input[i * PADDED + (y + 1) * 10 + x + 1];
        }
        out[o * 64 + y * 8 + x] = v > 0 ? v : 0;
      }
    }
  }
  return out;
}

/** How many numbers a fingerprint has (`fingerprintOf`). */
export const FINGERPRINT = 64;

/**
 * Names the network files and coin tosses fingerprints come from. Those kept
 * on devices (src/profile/habits.ts) only compare with others of the same
 * version: raise it when either changes, and measure again how alike is alike
 * enough there.
 */
export const FINGERPRINT_VERSION = 1;

/**
 * What the policy head saw on the board, in `FINGERPRINT` numbers: two
 * positions that ask for the same kind of moves have fingerprints that point
 * the same way. Each number is a sum of all the padded `planes`' squares, each
 * added or taken away by a fixed coin toss (`FINGERPRINT_VERSION`), which keeps
 * the angle between two boards.
 */
function fingerprintOf(planes: Float32Array, count: number): Float32Array {
  const out = new Float32Array(FINGERPRINT);
  // xorshift32: the bits of each step are the next 32 tosses.
  let bits = 0x9e3779b9;
  for (let p = 0; p < count; p++) {
    for (let y = 1; y <= 8; y++) {
      for (let x = 1; x <= 8; x++) {
        const v = planes[p * PADDED + y * 10 + x];
        for (let from = 0; from < FINGERPRINT; from += 32) {
          bits ^= bits << 13;
          bits ^= bits >>> 17;
          bits ^= bits << 5;
          if (v === 0) continue;
          // Not a branch: the tosses are random, so a processor would guess half of them wrong.
          for (let b = 0; b < 32; b++) out[from + b] += v * (((bits >>> b) & 1) * 2 - 1);
        }
      }
    }
  }
  return out;
}

/** Turns scores into chances that add up to 1, each growing with its score's exponential. */
export function softmax(logits: Float32Array): Float32Array {
  const max = Math.max(...logits);
  const out = logits.map((v) => Math.exp(v - max));
  const sum = out.reduce((a, b) => a + b, 0);
  return out.map((v) => v / sum);
}

/** The value head's layers: a 1x1 convolution, then two dense ones. */
type ValueHead = readonly [conv: Layer, hidden: Layer, out: Layer];

/** How likely the side to move is to win, draw and lose, from the tower's output `x`. */
function winDrawLoss(x: Float32Array, channels: number, [conv, hidden, out]: ValueHead) {
  return softmax(dense(dense(pointwise(x, channels, conv), hidden, true), out, false));
}

/** A network's numbers as its .bin file has them (scripts/convert-maia.mjs says how it is laid out). */
export interface NetworkFile {
  /** Whether a value head follows the policy head: files of version 2 have one. */
  readonly hasValue: boolean;
  readonly blocks: number;
  /** Each layer's weights, then its biases, from the input to the heads. */
  readonly tensors: readonly Float32Array[];
}

/** Where a .bin file's tensors start, after "MAIA", its version, and the number of blocks and of two kinds of channels. */
const TENSORS_AT = 12;

/** A layer is two tensors, its weights and its biases. The input has one layer, each block two convolutions and two dense ones, and the policy head two. */
const tensorsBeforeValue = (blocks: number) => 2 * (1 + 4 * blocks + 2);

/** The value head has three layers. */
const VALUE_TENSORS = 6;

/** Reads the numbers of a .bin file, which has each as 16 bits between its tensor's smallest and largest. */
export function readNetworkFile(bytes: ArrayBuffer | Uint8Array): NetworkFile {
  const view =
    bytes instanceof Uint8Array
      ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : new DataView(bytes);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );
  const version = view.getUint16(4, true);
  if (magic !== 'MAIA' || (version !== 1 && version !== 2)) {
    throw new Error('Not a Maia network file');
  }
  const tensors: Float32Array[] = [];
  for (let at = TENSORS_AT; at < view.byteLength;) {
    const min = view.getFloat32(at, true);
    const max = view.getFloat32(at + 4, true);
    const values = new Float32Array(view.getUint32(at + 8, true));
    at += 12;
    const step = (max - min) / 0xffff;
    for (let i = 0; i < values.length; i++, at += 2) {
      values[i] = min + view.getUint16(at, true) * step;
    }
    tensors.push(values);
  }
  const hasValue = version === 2;
  const blocks = view.getUint16(6, true);
  // One cut short between two tensors reads well so far.
  if (tensors.length !== tensorsBeforeValue(blocks) + (hasValue ? VALUE_TENSORS : 0)) {
    throw new Error('Not a whole Maia network file');
  }
  return { hasValue, blocks, tensors };
}

/** How many channels the tower has: the input's layer has a bias for each. */
const channelsOf = (tensors: NetworkFile['tensors']) => tensors[1].length;

/** `file` without its value head, if it has one. */
export const withoutValue = ({ blocks, tensors }: NetworkFile): NetworkFile => ({
  hasValue: false,
  blocks,
  tensors: tensors.slice(0, tensorsBeforeValue(blocks)),
});

/**
 * Lays the tensors of `file`, up to the end of its policy head, end to end in
 * `weights`, which must be of their size. Returns `file` with its tensors
 * there, so that it changes with `weights`.
 */
export function layWeights(file: NetworkFile, weights: Float32Array): NetworkFile {
  const { tensors } = withoutValue(file);
  if (tensors.reduce((sum, { length }) => sum + length, 0) !== weights.length)
    throw new Error("The network isn't of the shape Maia's are");
  let at = 0;
  const laid = tensors.map((tensor) => {
    const place = weights.subarray(at, (at += tensor.length));
    place.set(tensor);
    return place;
  });
  return { ...file, tensors: [...laid, ...file.tensors.slice(laid.length)] };
}

/** The value head of the network in `file`, if it has one. */
function valueHeadOf({ hasValue, blocks, tensors }: NetworkFile): ValueHead | undefined {
  if (!hasValue) return undefined;
  const from = tensorsBeforeValue(blocks);
  const layer = (i: number) => ({
    weights: tensors[from + 2 * i],
    biases: tensors[from + 2 * i + 1],
  });
  return [layer(0), layer(1), layer(2)];
}

/** The .bin file `readNetworkFile` reads as `file`, less what 16 bits a number round off. */
export function networkFileBytes({ hasValue, blocks, tensors }: NetworkFile): ArrayBuffer {
  const size = tensors.reduce((sum, { length }) => sum + 12 + 2 * length, TENSORS_AT);
  const view = new DataView(new ArrayBuffer(size));
  for (let i = 0; i < 4; i++) view.setUint8(i, 'MAIA'.charCodeAt(i));
  const channels = channelsOf(tensors);
  // As many as the biases of the first block's first dense layer.
  const squeezed = tensors[7].length;
  [hasValue ? 2 : 1, blocks, channels, squeezed].forEach((n, i) =>
    view.setUint16(4 + 2 * i, n, true),
  );
  let at = TENSORS_AT;
  for (const tensor of tensors) {
    let min = Infinity;
    let max = -Infinity;
    for (const v of tensor) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (min === max) max = min + 1;
    view.setFloat32(at, min, true);
    view.setFloat32(at + 4, max, true);
    view.setUint32(at + 8, tensor.length, true);
    at += 12;
    for (let i = 0; i < tensor.length; i++, at += 2) {
      view.setUint16(at, Math.round(((tensor[i] - min) / (max - min)) * 0xffff), true);
    }
  }
  return view.buffer;
}

/** What the network makes of a position (`startNetwork`). */
export interface NetworkOutput {
  /** A score for every kind of move from every square (80 planes x 64 squares; see `policySlot`). */
  readonly policy: Float32Array;
  /** What the position is like, to compare it with others (`fingerprintOf`). */
  readonly fingerprint: Float32Array;
  /**
   * How likely the side to move is to win, draw and lose, adding up to 1;
   * absent for a network without a value head.
   */
  readonly wdl?: Float32Array;
}

/** Runs a network on input planes from `prepareInput`. */
export type RunNetwork = (planes: Float32Array) => NetworkOutput;

/** What the WebAssembly of scripts/maia/network.c exports: where its numbers lie, boards as `pad` lays them. */
interface NetworkExports {
  readonly memory: WebAssembly.Memory;
  weightsAt(): number;
  weightCount(): number;
  planesAt(): number;
  /** The tower's output, which the value head reads. */
  topAt(): number;
  /** What the policy head's last layer reads. */
  headAt(): number;
  scoresAt(): number;
  forward(): void;
}

/** Loads the network of a .bin file into `compiled`, the WebAssembly of scripts/maia/network.c. */
export function startNetwork(
  compiled: WebAssembly.Module,
  bytes: ArrayBuffer | Uint8Array,
): RunNetwork {
  const { exports } = new WebAssembly.Instance(compiled, { math: { exp: Math.exp } });
  const c = exports as unknown as NetworkExports;
  const planesOf = (at: number, count: number) =>
    new Float32Array(c.memory.buffer, at, count * PADDED);

  const file = readNetworkFile(bytes);
  layWeights(file, new Float32Array(c.memory.buffer, c.weightsAt(), c.weightCount()));
  const channels = channelsOf(file.tensors);
  const valueHead = valueHeadOf(file);
  const planesIn = planesOf(c.planesAt(), INPUT_PLANES);
  const top = planesOf(c.topAt(), channels);
  const head = planesOf(c.headAt(), channels);
  const scores = planesOf(c.scoresAt(), POLICY_PLANES);
  return (planes) => {
    planesIn.set(pad(planes, INPUT_PLANES));
    c.forward();
    return {
      policy: unpad(scores, POLICY_PLANES),
      fingerprint: fingerprintOf(head, channels),
      wdl: valueHead && winDrawLoss(top, channels, valueHead),
    };
  };
}
