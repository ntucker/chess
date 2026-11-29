import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';

import { boardSquareSize, squareOffset } from './drawing';

describe('squareOffset', () => {
  it('counts from the top left corner as each side sees the board', () => {
    expect(squareOffset('a8', 'white')).toEqual([0, 0]);
    expect(squareOffset('c6', 'white')).toEqual([2, 2]);
    expect(squareOffset('a8', 'black')).toEqual([7, 7]);
    expect(squareOffset('h1', 'black')).toEqual([0, 0]);
  });
});

describe('boardSquareSize', () => {
  it('rounds each square down to whole device pixels', () => {
    expect(boardSquareSize(640, 1)).toBe(80);
    expect(boardSquareSize(645, 1)).toBe(80);
    expect(boardSquareSize(645, 2)).toBe(80.5);
    expect(boardSquareSize(362, 1.5)).toBeCloseTo(45 - 1 / 3);
    expect(boardSquareSize(363, 1.5)).toBeCloseTo(45 + 1 / 3);
  });

  // Fails when a chessground upgrade changes how it sizes the board: make
  // boardSquareSize match its new updateBounds, then update this line.
  it("copies chessground's own rounding", () => {
    const render = readFileSync(require.resolve('@lichess-org/chessground/render'), 'utf8');
    expect(render).toContain(
      'const width = (Math.floor((bounds.width * window.devicePixelRatio) / 8) * 8) / window.devicePixelRatio;',
    );
  });
});
