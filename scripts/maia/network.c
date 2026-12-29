// Maia's network, one position at a time: the tower and the policy head.
// scripts/build-maia-workers.mjs builds it alone into src/maia/network.wasm, which
// src/maia/network.ts drives, and as part of gradient.c.
//
// In C for WebAssembly's 128-bit vectors, which JavaScript has no access to:
// they make it about 6 times faster than it was in TypeScript.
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
#define AT(y, x) (((y) + 1) * 10 + (x) + 1)
#define EACH_SQUARE(i, plane)                                                                      \
  for (int y_ = 0; y_ < 8; y_++)                                                                   \
    for (int i = (plane) * GRID + AT(y_, 0), end_ = i + 8; i < end_; i++)

__attribute__((import_module("math"), import_name("exp"))) float expOf(float);

// The weights in the order of the network's file: a convolution's by output plane, input plane, square.
#define CONVOLUTION(from, to) \
  struct {                    \
    float weights[(to) * (from) * 9], biases[to]; \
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
static Network network;

typedef float Board[CHANNELS * GRID];

// What the network reads: a position's input planes.
static float planes[INPUTS * GRID];
// What it makes of them on the way out: the tower's boards, what the policy
// head's last layer reads, and a score for each move.
static Board top, head;
static float scores[MOVES * GRID];

float *weightsAt(void) { return (float *)&network; }
int weightCount(void) { return sizeof(Network) / sizeof(float); }
float *planesAt(void) { return planes; }
float *topAt(void) { return top; }
float *headAt(void) { return head; }
float *scoresAt(void) { return scores; }

#define LOAD(p) wasm_v128_load(p)
#define ADD_PRODUCT(sum, a, b) sum = wasm_f32x4_add(sum, wasm_f32x4_mul(a, b))

// A 3x3 convolution. It sums four rows of an output plane at a time, which fill the vector registers.
static void convolve(const float *restrict in, int inputs, const float *restrict weights,
                     const float *restrict biases, int outputs, float *restrict out) {
  for (int o = 0; o < outputs; o++)
    for (int y = 0; y < 8; y += 4) {
      v128_t bias = wasm_f32x4_splat(biases ? biases[o] : 0);
      v128_t a0 = bias, a1 = bias, b0 = bias, b1 = bias, c0 = bias, c1 = bias, d0 = bias, d1 = bias;
      const float *w = weights + o * inputs * 9;
      for (int i = 0; i < inputs; i++)
        for (int k = 0; k < 9; k++, w++) {
          v128_t weight = wasm_v128_load32_splat(w);
          const float *p = in + i * GRID + (y + k / 3) * 10 + k % 3;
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

#define FORWARD(in, inputs, layer, outputs, out) \
  convolve(in, inputs, network.layer.weights, network.layer.biases, outputs, out)

static void relu(Board board) {
  for (int i = 0; i < CHANNELS * GRID; i++) board[i] = board[i] > 0 ? board[i] : 0;
}

// What each block keeps of its way forward, for the way back (gradient.c).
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

// One position through the network, from `planes` to `top`, `head` and `scores`.
void forward(void) {
  FORWARD(planes, INPUTS, input, CHANNELS, kept[0].in);
  relu(kept[0].in);
  for (int b = 0; b < BLOCKS; b++) blockForward(b, b + 1 < BLOCKS ? kept[b + 1].in : top);
  FORWARD(top, CHANNELS, policy1, CHANNELS, head);
  relu(head);
  FORWARD(head, CHANNELS, policy, MOVES, scores);
}
