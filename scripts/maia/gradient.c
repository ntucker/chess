// How to change Maia's network so that it finds a given move likelier: one
// position forward through the network, and the gradient of every weight
// backward. Built into the app's tuner by scripts/build-maia-workers.mjs, and driven
// by src/maia/tuning/gradient.ts.
#include "network.c"

#define MOST_LEGAL 256

// The gradient of each weight.
static Network gradient;

// What a position gives to `learn` beside its `planes`: the slots of its legal
// moves in the policy output (policy.ts), the move played first.
static int slots[MOST_LEGAL];

float *gradientAt(void) { return (float *)&gradient; }
int *slotsAt(void) { return slots; }

// The compiler calls it for large zeroed arrays; there is no C library here.
void *memset(void *to, int value, unsigned long count) {
  for (unsigned long i = 0; i < count; i++) ((volatile char *)to)[i] = value;
  return to;
}

static float total(v128_t v) {
  return wasm_f32x4_extract_lane(v, 0) + wasm_f32x4_extract_lane(v, 1) +
         wasm_f32x4_extract_lane(v, 2) + wasm_f32x4_extract_lane(v, 3);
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

// Adds the gradient of a layer. BACK does too, and gives that of its input.
#define LEARN(in, inputs, layer, outputs, change) \
  addWeightGradient(in, inputs, change, outputs, gradient.layer.weights[0][0], gradient.layer.biases)
#define BACK(in, inputs, layer, outputs, change, inChange) \
  LEARN(in, inputs, layer, outputs, change);               \
  convolveBack(change, outputs, network.layer.weights[0][0], inputs, inChange)

// A ReLU's gradient: none where its output, `board`, is 0.
static void reluBack(Board change, const Board board) {
  for (int i = 0; i < CHANNELS * GRID; i++) change[i] = board[i] > 0 ? change[i] : 0;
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
  static Board change, headChange;
  static float scoresChange[MOVES * GRID];

  forward();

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
