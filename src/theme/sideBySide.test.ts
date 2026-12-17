import { describe, expect, it, jest } from '@jest/globals';

import { NARROW_PX, NATIVE_PARTS, PROGRAM_FLOOR, PROGRAM_MAX, PX } from '@/theme/narrow';

import {
  BOARD_COLUMN_MAX,
  BOARD_COLUMN_WIDTH,
  boardColumnLimit,
  NARROW_PAGE_MIN,
  PROGRAM_WIDTH,
  STAGE_GAP,
  wideProgramWidth,
} from './sideBySide';

// Jest can't load a stylesheet.
jest.mock('@/theme/narrow.css', () => ({}));

// The native twin of the web's clamp (boardColumnLimitCss).
describe('boardColumnLimit', () => {
  // What the board column needs beside the board: the disc and its gap.
  const beside = NARROW_PX['player-disc'] + NARROW_PX['player-disc-gap'];

  it('shrinks the board to its smallest in a short window, as the web does', () => {
    expect(boardColumnLimit(568, PX.narrow)).toBe(NARROW_PX['board-min'] + beside);
  });

  it('fits the board to the height between, and to its largest in a tall one', () => {
    expect(boardColumnLimit(4000, PX.wide)).toBe(BOARD_COLUMN_MAX);
    expect(boardColumnLimit(900, PX.narrow)).toBeGreaterThan(boardColumnLimit(800, PX.narrow));
  });

  it('keeps room under the panel for controls fixed there', () => {
    expect(boardColumnLimit(800, PX.narrow, true)).toBe(
      boardColumnLimit(800, PX.narrow) - NARROW_PX['program-foot'],
    );
  });
});

describe('NARROW_PAGE_MIN', () => {
  it('fits a 640-tall phone less its status bar and gesture bar, with controls fixed under the panel', () => {
    expect(NARROW_PAGE_MIN).toBeLessThanOrEqual(640 - 24 - 16);
    // Those controls take their room from the panel's floor, not the page's.
    expect(NATIVE_PARTS['footed-program'].narrow?.minHeight).toBe(
      PROGRAM_FLOOR - NARROW_PX['program-foot'],
    );
  });
});

// The native twin of the web's clamp (WIDE_PROGRAM_WIDTH_CSS).
describe('wideProgramWidth', () => {
  const least = BOARD_COLUMN_WIDTH + STAGE_GAP + PROGRAM_WIDTH;

  it('starts from its own width in the narrowest stage that holds both', () => {
    expect(wideProgramWidth(least)).toBe(PROGRAM_WIDTH);
  });

  it('takes half of any room past that, then stops a column wide', () => {
    // A 760-wide stage, as an 800-wide portrait tablet has: 92 past the least, half each.
    expect(wideProgramWidth(least + 92)).toBe(PROGRAM_WIDTH + 46);
    expect(wideProgramWidth(1400)).toBe(PROGRAM_MAX);
  });
});
