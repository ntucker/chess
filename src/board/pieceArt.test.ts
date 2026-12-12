import { describe, expect, it } from '@jest/globals';
import { COLORS, ROLES } from 'chessops/types';

import { pieceColors, pieceTones } from '@/theme/pieceColors';

import { pieceSvg } from './pieceArt';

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
