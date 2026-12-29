// How to change Maia's network so that it finds a given move likelier: one
// position forward through the network (src/maia/network.ts runs the same one)
// and the gradient of every weight backward. Built into the app's tuner by
// scripts/build-tuner.mjs, and driven by src/maia/tuning/gradient.ts.
//
// In C for WebAssembly's 128-bit vectors, which JavaScript has no access to:
// they make it about 5 times faster.
//
// A board is a 10x10 grid: 8x8 squares with a border of zeros, so a 3x3
// convolution needs no edge checks.
#include <wasm_simd128.h>

#define INPUTS 112
#define CHANNELS 64
#define BLOCKS 6
#define SQUEEZED 8 // the channels between a block's two dense layers
#define MOVES 80   // planes of the policy output, one for each kind of move
#define GRID 100
#define MOST_LEGAL 256
#define AT(y, x) (((y) + 1) * 10 + (x) + 1)
#define EACH_SQUARE(i, plane)                                                                      \
  for (int y_ = 0; y_ < 8; y_++)                                                                   \
    for (int i = (plane) * GRID + AT(y_, 0), end_ = i + 8; i < end_; i++)

__attribute__((import_module("math"), import_name("exp"))) float expOf(float);

// The weights in the order of the network's file, and their gradient in the same order.
#define CONVOLUTION(from, to) \
  struct {                    \
    float weights[to][from][9], biases[to]; \
  }
typedef struct {
  CONVOLUTION(INPUTS, CHANNELS) input;
  struct {
    CONVOLUTION(CHANNELS, CHANNELS) conv1, conv2;
    float w1[SQUEEZED][CHANNELS], b1[SQUEEZED], w2[2 * CHANNELS][SQUEEZED], b2[2 * CHANNELS];
  } blocks[BLOCKS];
  CONVOLUTION(CHANNELS, CHANNELS) policy1;
  CONVOLUTION(CHANNELS, MOVES) policy;
} Network;
static Network network, gradient;

typedef float Board[CHANNELS * GRID];

// What a position gives to `learn`: its input planes, and the slots of its
// legal moves in the policy output (policy.ts), the move played first.
static float planes[INPUTS * GRID];
static int slots[MOST_LEGAL];

float *weightsAt(void) { return (float *)&network; }
float *gradientAt(void) { return (float *)&gradient; }
int weightCount(void) { return sizeof(Network) / sizeof(float); }
float *planesAt(void) { return planes; }
int *slotsAt(void) { return slots; }

// The compiler calls it for large zeroed arrays; there is no C library here.
void *memset(void *to, int value, unsigned long count) {
  for (unsigned long i = 0; i < count; i++) ((volatile char *)to)[i] = value;
  return to;
}

#define LOAD(p) wasm_v128_load(p)
#define ADD_PRODUCT(sum, a, b) sum = wasm_f32x4_add(sum, wasm_f32x4_mul(a, b))

static float total(v128_t v) {
  return wasm_f32x4_extract_lane(v, 0) + wasm_f32x4_extract_lane(v, 1) +
         wasm_f32x4_extract_lane(v, 2) + wasm_f32x4_extract_lane(v, 3);
}

// A 3x3 convolution. It sums four rows of an output plane at a time, which fill the vector registers.
static void convolve(const float *restrict in, int inputs, const float *restrict weights,
                     const float *restrict biases, int outputs, float *restrict out) {
  for (int o = 0; o < outputs; o++)
    for (int y = 0; y < 8; y += 4) {
      v128_t bias = wasm_f32x4_splat(biases ? biases[o] : 0);
      v128_t a0 = bias, a1 = bias, b0 = bias, b1 = bias, c0 = bias, c1 = bias, d0 = bias, d1 = bias;
      const float *w = weights + o * inputs * 9;
      for (const float *row = in + y * 10, *end = row + inputs * GRID; row < end; row += GRID)
        for (int k = 0; k < 9; k++, w++) {
          v128_t weight = wasm_v128_load32_splat(w);
          const float *p = row + k / 3 * 10 + k % 3;
          ADD_PRODUCT(a0, weight, LOAD(p));
          ADD_PRODUCT(a1, weight, LOAD(p + 4));
          ADD_PRODUCT(b0, weight, LOAD(p + 10));
          ADD_PRODUCT(b1, weight, LOAD(p + 14));
          ADD_PRODUCT(c0, weight, LOAD(p + 20));
          ADD_PRODUCT(c1, weight, LOAD(p + 24));
          ADD_PRODUCT(d0, weight, LOAD(p + 30));
          ADD_PRODUCT(d1, weight, LOAD(p + 34));
        }
      float *to = out + o * GRID + AT(y, 0);
      wasm_v128_store(to, a0);
      wasm_v128_store(to + 4, a1);
      wasm_v128_store(to + 10, b0);
      wasm_v128_store(to + 14, b1);
      wasm_v128_store(to + 20, c0);
      wasm_v128_store(to + 24, c1);
      wasm_v128_store(to + 30, d0);
      wasm_v128_store(to + 34, d1);
    }
}

// Adds a convolution's own gradient, from its input and the gradient of its output.
static void addWeightGradient(const float *restrict in, int inputs, const float *restrict change,
                              int outputs, float *restrict weights, float *restrict biases) {
  for (int o = 0; o < outputs; o++) {
    const float *out = change + o * GRID + AT(0, 0);
    for (int i = 0; i < inputs; i++)
      for (int row = 0; row < 3; row++, weights += 3) {
        v128_t s0 = wasm_f32x4_splat(0), s1 = s0, s2 = s0;
        for (int y = 0; y < 8; y++) {
          const float *p = in + i * GRID + (y + row) * 10;
          v128_t left = LOAD(out + y * 10), right = LOAD(out + y * 10 + 4);
          ADD_PRODUCT(s0, left, LOAD(p));
          ADD_PRODUCT(s0, right, LOAD(p + 4));
          ADD_PRODUCT(s1, left, LOAD(p + 1));
          ADD_PRODUCT(s1, right, LOAD(p + 5));
          ADD_PRODUCT(s2, left, LOAD(p + 2));
          ADD_PRODUCT(s2, right, LOAD(p + 6));
        }
        weights[0] += total(s0);
        weights[1] += total(s1);
        weights[2] += total(s2);
      }
    EACH_SQUARE(i, o) biases[o] += change[i];
  }
}

// The gradient of a convolution's input from that of its output: a convolution
// the other way, with each kernel turned round.
static void convolveBack(const float *change, int outputs, const float *weights, int inputs,
                         float *in) {
  static float turned[MOVES * CHANNELS * 9];
  for (int i = 0; i < inputs; i++)
    for (int o = 0; o < outputs; o++)
      for (int k = 0; k < 9; k++)
        turned[(i * outputs + o) * 9 + k] = weights[(o * inputs + i) * 9 + 8 - k];
  convolve(change, outputs, turned, 0, inputs, in);
}

#define FORWARD(in, inputs, layer, outputs, out) \
  convolve(in, inputs, network.layer.weights[0][0], network.layer.biases, outputs, out)
// Adds the gradient of a layer. BACK does too, and gives that of its input.
#define LEARN(in, inputs, layer, outputs, change) \
  addWeightGradient(in, inputs, change, outputs, gradient.layer.weights[0][0], gradient.layer.biases)
#define BACK(in, inputs, layer, outputs, change, inChange) \
  LEARN(in, inputs, layer, outputs, change);               \
  convolveBack(change, outputs, network.layer.weights[0][0], inputs, inChange)

static void relu(Board board) {
  for (int i = 0; i < CHANNELS * GRID; i++) board[i] = board[i] > 0 ? board[i] : 0;
}

// A ReLU's gradient: none where its output, `board`, is 0.
static void reluBack(Board change, const Board board) {
  for (int i = 0; i < CHANNELS * GRID; i++) change[i] = board[i] > 0 ? change[i] : 0;
}

// What each block keeps of its way forward, for the way back.
static struct {
  Board in, middle, out;
  float average[CHANNELS], squeezed[SQUEEZED], scale[CHANNELS];
} kept[BLOCKS];

static void blockForward(int b, Board next) {
  FORWARD(kept[b].in, CHANNELS, blocks[b].conv1, CHANNELS, kept[b].middle);
  relu(kept[b].middle);
  FORWARD(kept[b].middle, CHANNELS, blocks[b].conv2, CHANNELS, kept[b].out);
  for (int c = 0; c < CHANNELS; c++) {
    float sum = 0;
    EACH_SQUARE(i, c) sum += kept[b].out[i];
    kept[b].average[c] = sum / 64;
  }
  for (int s = 0; s < SQUEEZED; s++) {
    float sum = network.blocks[b].b1[s];
    for (int c = 0; c < CHANNELS; c++) sum += network.blocks[b].w1[s][c] * kept[b].average[c];
    kept[b].squeezed[s] = sum > 0 ? sum : 0;
  }
  float gates[2 * CHANNELS];
  for (int g = 0; g < 2 * CHANNELS; g++) {
    gates[g] = network.blocks[b].b2[g];
    for (int s = 0; s < SQUEEZED; s++) gates[g] += network.blocks[b].w2[g][s] * kept[b].squeezed[s];
  }
  for (int c = 0; c < CHANNELS; c++) {
    float scale = kept[b].scale[c] = 1 / (1 + expOf(-gates[c]));
    EACH_SQUARE(i, c) next[i] = scale * kept[b].out[i] + gates[CHANNELS + c] + kept[b].in[i];
  }
  relu(next);
}

// Takes the gradient of the block's output, less where its ReLU cut it, to that of its input.
static void blockBack(int b, Board change) {
  float squeezedChange[SQUEEZED] = {0}, averageChange[CHANNELS] = {0};
  for (int g = 0; g < 2 * CHANNELS; g++) {
    int c = g % CHANNELS;
    float gate = 0;
    if (g < CHANNELS) {
      EACH_SQUARE(i, c) gate += change[i] * kept[b].out[i];
      gate *= kept[b].scale[c] * (1 - kept[b].scale[c]);
    } else EACH_SQUARE(i, c) gate += change[i];
    gradient.blocks[b].b2[g] += gate;
    for (int s = 0; s < SQUEEZED; s++) {
      gradient.blocks[b].w2[g][s] += gate * kept[b].squeezed[s];
      squeezedChange[s] += gate * network.blocks[b].w2[g][s];
    }
  }
  for (int s = 0; s < SQUEEZED; s++) {
    if (kept[b].squeezed[s] <= 0) continue;
    gradient.blocks[b].b1[s] += squeezedChange[s];
    for (int c = 0; c < CHANNELS; c++) {
      gradient.blocks[b].w1[s][c] += squeezedChange[s] * kept[b].average[c];
      averageChange[c] += squeezedChange[s] * network.blocks[b].w1[s][c];
    }
  }
  static Board outChange, middleChange, inChange;
  for (int c = 0; c < CHANNELS; c++)
    EACH_SQUARE(i, c) outChange[i] = change[i] * kept[b].scale[c] + averageChange[c] / 64;
  BACK(kept[b].middle, CHANNELS, blocks[b].conv2, CHANNELS, outChange, middleChange);
  reluBack(middleChange, kept[b].middle);
  BACK(kept[b].in, CHANNELS, blocks[b].conv1, CHANNELS, middleChange, inChange);
  for (int i = 0; i < CHANNELS * GRID; i++) change[i] += inChange[i];
}

// Adds to the gradient what makes the first of the `legal` slots likelier in
// the position of `planes`, and returns how likely the network finds it now,
// from 0 to 1.
float learn(int legal) {
  static Board top, head, change, headChange;
  static float scores[MOVES * GRID], scoresChange[MOVES * GRID];

  FORWARD(planes, INPUTS, input, CHANNELS, kept[0].in);
  relu(kept[0].in);
  for (int b = 0; b < BLOCKS; b++) blockForward(b, b + 1 < BLOCKS ? kept[b + 1].in : top);
  FORWARD(top, CHANNELS, policy1, CHANNELS, head);
  relu(head);
  FORWARD(head, CHANNELS, policy, MOVES, scores);

  // The legal moves' shares, and the gradient of the played one's logarithm.
  int at[MOST_LEGAL];
  float largest = -1e30f, sum = 0;
  for (int m = 0; m < legal; m++) {
    int square = slots[m] % 64;
    at[m] = slots[m] / 64 * GRID + AT(square / 8, square % 8);
    if (scores[at[m]] > largest) largest = scores[at[m]];
  }
  memset(scoresChange, 0, sizeof scoresChange);
  for (int m = 0; m < legal; m++) sum += scoresChange[at[m]] = expOf(scores[at[m]] - largest);
  for (int m = 0; m < legal; m++) scoresChange[at[m]] /= sum;
  float share = scoresChange[at[0]];
  scoresChange[at[0]] -= 1;

  BACK(head, CHANNELS, policy, MOVES, scoresChange, headChange);
  reluBack(headChange, head);
  BACK(top, CHANNELS, policy1, CHANNELS, headChange, change);
  reluBack(change, top);
  for (int b = BLOCKS - 1; b >= 0; b--) {
    blockBack(b, change);
    reluBack(change, kept[b].in);
  }
  LEARN(planes, INPUTS, input, CHANNELS, change);
  return share;
}
