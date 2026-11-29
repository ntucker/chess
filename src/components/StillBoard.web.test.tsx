import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { StillBoard } from './StillBoard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  jest.restoreAllMocks();
});

/** The still board's width as first painted, in a frame `frame` px wide. */
function paintedWidth(frame: number) {
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: frame, height: frame } as DOMRect);
  const host = document.createElement('div');
  const root = createRoot(host);
  // act() flushes layout effects but not onLayout, which comes frames later.
  act(() => root.render(<StillBoard moves={[]} orientation="white" />));
  const board = host.firstElementChild?.firstElementChild as HTMLElement | null;
  const width = board ? getComputedStyle(board).width : undefined;
  act(() => root.unmount());
  return width;
}

describe('StillBoard', () => {
  it("takes chessground's size without waiting for onLayout", () => {
    expect(paintedWidth(645)).toBe('640px');
    // A fractional frame, which rounding to whole pixels would tip up to 416.
    expect(paintedWidth(415.6)).toBe('408px');
  });

  it('fills the frame while the frame has no size', () => {
    expect(paintedWidth(0)).toBe('100%');
  });
});
