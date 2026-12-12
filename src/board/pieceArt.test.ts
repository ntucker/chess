import { describe, expect, it } from '@jest/globals';
import { COLORS, ROLES } from 'chessops/types';

import { pieceColors, pieceTones } from '@/theme/pieceColors';

import { pieceSvg } from './pieceArt';

const gradientId = (svg: string) => /<linearGradient id="([^"]+)"/.exec(svg)?.[1];

describe('pieceSvg', () => {
  it("fills each piece with its own side's gradient", () => {
    for (const color of COLORS)
      for (const role of ROLES) {
        const svg = pieceSvg(role, color);
        const id = gradientId(svg);
        expect(id).toMatch(/^[\w-]+$/);
        expect(svg).toContain(`fill="url(#${id})"`);
        expect(svg).toContain(`stop-color="${pieceTones[color].lit}"`);
        expect(svg).toContain(`stop-color="${pieceTones[color].shade}"`);
      }
  });

  it('gives every piece and ink a gradient id of its own, so inline pieces never share one', () => {
    const ids = COLORS.flatMap((color) =>
      ROLES.flatMap((role) =>
        COLORS.map((ink) => gradientId(pieceSvg(role, color, pieceColors[ink]))),
      ),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('outlines the piece in its ink', () => {
    expect(pieceSvg('king', 'black', pieceColors.white)).toContain(`stroke="${pieceColors.white}"`);
  });
});
