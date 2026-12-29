import type { WatchOptions } from '@/engine/uciEngine';
import { sacrificesAfter } from '@/review/exchange';

/**
 * How deep a search of the sacrifices alone goes. It only names moves, each
 * then judged by a sketch after it, so it ends before a sketch does
 * (`SKETCH_DEPTH`), at the least depth the app's engines tell
 * (`FIRST_FORWARDED_DEPTH`, src/engine/uci.ts): at 100 positions of real games it took 31 ms in Node
 * against a sketch's 225, and named the two sacrifices found to set a trap,
 * one of which depth 4 missed.
 */
const SACRIFICES_DEPTH = 10;

/**
 * The search of the piece sacrifices alone in the position after `line`
 * (`sacrificesAfter`), ranking the best `ranks`: final with no line where
 * there are none (`WatchOptions.only`).
 */
export const sacrificesOnly = (line: readonly string[], ranks: number) =>
  ({ ranks, only: sacrificesAfter(line), depth: SACRIFICES_DEPTH }) satisfies WatchOptions;
