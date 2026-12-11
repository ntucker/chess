import { describe, expect, it } from '@jest/globals';
import { contrastRatio } from '@reactive/silk-core';

import { TONES, type Tone } from '@/board/drawing';

import { toneColors } from './drawingTones';
import { pieceColors } from './pieceColors';

type Matrix = readonly (readonly [number, number, number])[];

// How each eye sees linear sRGB: Machado, Oliveira and Fernandes (2009),
// severity 1, for the two common red-green color blindnesses.
const EYES: Readonly<Record<string, Matrix>> = {
  'normal vision': [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
};

/** The smallest OKLab distance at which two tones are still told apart at a glance. */
const MIN_APART = 0.1;

/**
 * Pairs that may look alike, since they never share a shape (Tone's rule in
 * src/board/drawing.ts, where a label's text counts as shape): `plan` draws
 * dashed, numbered arrows and route labels ("→c5"); `target` draws rings,
 * crosshairs, tints and labels on a target ("target", "3 v 3"). Both
 * mark what a side aims at, and keeping them apart by tone would turn one of
 * them red or pale.
 */
const SHAPE_APART = new Set<`${Tone}/${Tone}`>(['plan/target']);

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

/** `hex` in OKLab as `eye` sees it. */
function oklab(hex: string, eye: Matrix): readonly number[] {
  const rgb = [1, 3, 5].map((at) => linear(parseInt(hex.slice(at, at + 2), 16) / 255));
  const [r, g, b] = eye.map((row) =>
    Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])),
  );
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const pairs = TONES.flatMap((a, i) => TONES.slice(i + 1).map((b) => [a, b] as const)).filter(
  ([a, b]) => !SHAPE_APART.has(`${a}/${b}`) && !SHAPE_APART.has(`${b}/${a}`),
);

describe('toneColors', () => {
  it.each(Object.entries(EYES))('keeps every pair of tones apart in %s', (_, eye) => {
    const close = pairs
      .map(([a, b]) => {
        const [x, y] = [oklab(toneColors[a], eye), oklab(toneColors[b], eye)];
        return { pair: `${a}/${b}`, apart: Math.hypot(...x.map((value, at) => value - y[at])) };
      })
      .filter(({ apart }) => apart < MIN_APART);
    expect(close).toEqual([]);
  });

  // A label's white text (pieceColors.white in src/board/marks.ts) sits on
  // the solid tone. (An arrow's step number does too, but chessground fades
  // its whole layer to 60%, the same for every tone.) 3:1 is the bar
  // moveQuality.ts's badge glyphs hold: a few characters set large on a mark.
  it.each(Object.entries(toneColors))('holds white text at 3:1 on %s', (_, color) => {
    expect(contrastRatio(color, pieceColors.white) ?? 0).toBeGreaterThanOrEqual(3);
  });
});
