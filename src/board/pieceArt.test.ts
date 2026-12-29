import { describe, expect, it } from '@jest/globals';
import { COLORS, ROLES } from 'chessops/types';

import CELTIC from '@/assets/pieces/celtic.json';
import { pieceColors, pieceTones } from '@/theme/pieceColors';

import { pieceSvg, pieceTemplate } from './pieceArt';

describe('pieceSvg', () => {
  it("fills each piece with its own side's gradient", () => {
    for (const color of COLORS)
      for (const role of ROLES) {
        const svg = pieceSvg(role, color, { gradientId: 'g1' });
        expect(svg).toContain('<linearGradient id="g1"');
        expect(svg).toContain('fill="url(#g1)"');
        expect(svg).toContain(`stop-color="${pieceTones[color].lit}"`);
        expect(svg).toContain(`stop-color="${pieceTones[color].shade}"`);
      }
  });

  it('outlines the piece in its ink', () => {
    expect(pieceSvg('king', 'black', { ink: pieceColors.white, gradientId: 'g1' })).toContain(
      `stroke="${pieceColors.white}"`,
    );
  });
});

it('starts every line and shading with an absolute move, as joined paths must', () => {
  for (const { lines, shading } of Object.values(CELTIC.pieces))
    for (const path of [...lines, ...shading]) expect(path).toMatch(/^M/);
});

describe('pieceTemplate', () => {
  it('fits the art, with its room around it, in a square one unit wide', () => {
    const numbers = (text: string) => text.match(/-?[\d.]+/g)!.map(Number);
    const [, box] = pieceSvg('king', 'white', { gradientId: 'g1' }).match(/viewBox="([^"]+)"/)!;
    const [left, top, width] = numbers(box);
    const drawn = pieceTemplate('k', 'king', 'white');
    const [, scaled, moved] = drawn.match(/transform="scale\(([^)]+)\) translate\(([^)]+)\)"/)!;
    const [scale] = numbers(scaled);
    const [x, y] = numbers(moved);
    expect([left + x, top + y]).toEqual([0, 0]);
    expect(scale * width).toBeCloseTo(1);
  });
});
