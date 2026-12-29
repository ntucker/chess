// Imports only `@reactive/silk-core/color`, which imports nothing, so the
// board's web view can use it (theme.ts imports all of Silk).
import { oklch } from '@reactive/silk-core/color';

/** The discs that stand for each side outside the board. */
export const pieceColors = {
  white: oklch(0.977, 0.011, 85),
  black: oklch(0.192, 0.029, 303),
} as const;

/** A piece's outline off the big board: the other side's disc color, so it shows on any surface. */
export const pieceOutlines = { white: pieceColors.black, black: pieceColors.white } as const;

/**
 * The pieces' paint (src/board/pieceArt.ts): each side's body shades from
 * `lit`, where the light falls, to `shade`. The board outlines both sides in
 * the black disc's ink.
 */
export const pieceTones = {
  white: { lit: oklch(0.99, 0.01, 85), shade: oklch(0.865, 0.039, 79.3) },
  black: { lit: oklch(0.479, 0.093, 305), shade: oklch(0.24, 0.065, 300) },
} as const;
