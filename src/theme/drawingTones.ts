import { oklch } from '@reactive/silk-core/color';

import type { Tone } from '@/board/drawing';

// The colors of the board's drawings (src/board/drawing.ts). Imports only
// `@reactive/silk-core/color`, which imports nothing, since the board runs in
// a web view on Android.
// The board looks the same in light and dark mode, so each tone has one
// color, chosen to read on both the parchment and the plum squares and to
// stay apart from the spotlight gold of the last move and the selection.
// No color reaches 3:1 contrast (WCAG's bar for shapes) against both squares:
// one dark enough to stand off the plum is nearly black, and one light enough
// is too pale for the parchment. So the tones stand apart from the squares by
// hue, as lichess's arrows do.
// Red-green color blindness takes most of that hue away, so the tones also
// stand apart by lightness: the green main tone is lighter than the red
// danger tone it is drawn beside. Each stays dark enough for the white text
// of a label or an arrow's step number. drawingTones.test.ts checks both.

export const toneColors: Readonly<Record<Tone, string>> = {
  main: oklch(0.627, 0.125, 167),
  other: oklch(0.555, 0.147, 257),
  engine: oklch(0.635, 0.12, 223),
  plan: oklch(0.641, 0.145, 63),
  danger: oklch(0.533, 0.197, 25),
  target: oklch(0.653, 0.173, 46),
};
