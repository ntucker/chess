import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { StillBoard } from './StillBoard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  jest.restoreAllMocks();
});

/** Frames report `width` px wide from now on. */
function frameWidth(width: number) {
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width, height: width } as DOMRect);
}

/** Renders a still board, and reads its width after `then` has run. */
function boardWidth(then?: (view: HTMLElement) => void) {
  const host = document.createElement('div');
  const root = createRoot(host);
  // act() flushes layout effects but not onLayout, which comes frames later.
  act(() => root.render(<StillBoard moves={[]} orientation="white" />));
  const view = host.firstElementChild as HTMLElement;
  if (then) act(() => then(view));
  const width = getComputedStyle(view.firstElementChild as HTMLElement).width;
  act(() => root.unmount());
  return width;
}

/**
 * Calls a view's onLayout as react-native-web does, with the whole-pixel
 * width it reports (its `useElementLayout` keeps the handler on the element).
 */
function layOut(view: HTMLElement, width: number) {
  const onLayout = (view as unknown as Record<string, (event: object) => void>)
    .__reactLayoutHandler;
  onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height: width } } });
}

describe('StillBoard', () => {
  it("takes chessground's size without waiting for onLayout", () => {
    frameWidth(645);
    expect(boardWidth()).toBe('640px');
    // A fractional frame, which rounding to whole pixels would tip up to 416.
    frameWidth(415.6);
    expect(boardWidth()).toBe('408px');
  });

  it("measures the frame's fractional width at each layout, not onLayout's rounded one", () => {
    frameWidth(645);
    expect(
      boardWidth((view) => {
        frameWidth(415.6);
        layOut(view, 416);
      }),
    ).toBe('408px');
  });

  it('fills the frame while the frame has no size', () => {
    frameWidth(0);
    expect(boardWidth()).toBe('100%');
  });
});
