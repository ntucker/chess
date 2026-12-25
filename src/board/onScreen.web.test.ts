import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { watchFirstPaint, watchSize } from './onScreen';

const { ResizeObserver: realObserver } = window;
let heard: ((to: number) => void) | undefined;

/** An element `width` by `height` pixels, whose observer hears each `resize` to a square. */
function setup(width: number, height = width) {
  const target = { getBoundingClientRect: () => new DOMRect(0, 0, width, height) } as Element;
  const resize = (to: number) => heard?.(to);
  return { target, resize };
}

beforeEach(() => {
  heard = undefined;
  window.ResizeObserver = class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe() {
      heard = (to) =>
        this.callback(
          [{ contentRect: new DOMRect(0, 0, to, to) } as ResizeObserverEntry],
          this as ResizeObserver,
        );
    }
    unobserve() {}
    disconnect() {
      heard = undefined;
    }
  };
});
afterEach(() => {
  window.ResizeObserver = realObserver;
});

describe('watchSize', () => {
  it('reports whether there is a size at once, then after each resize until stopped', () => {
    const { target, resize } = setup(320);
    const report = jest.fn<(sized: boolean) => void>();
    const stop = watchSize(target, report);
    expect(report.mock.calls).toEqual([[true]]);
    resize(0);
    resize(200);
    stop();
    resize(0);
    expect(report.mock.calls).toEqual([[true], [false], [true]]);
  });

  it.each([
    ['hidden', 0, 0],
    ['with no height yet', 320, 0],
  ])('reports no size for an element laid out %s', (_, width, height) => {
    const report = jest.fn<(sized: boolean) => void>();
    watchSize(setup(width, height).target, report);
    expect(report.mock.calls).toEqual([[false]]);
  });
});

describe('watchFirstPaint', () => {
  // Fakes animation frames too.
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  /** Two frames: the first paints, and the second's callbacks follow that paint. */
  const paint = () => {
    jest.advanceTimersToNextFrame();
    jest.advanceTimersToNextFrame();
  };
  const watch = (size: number) => {
    const { target, resize } = setup(size);
    const onShown = jest.fn();
    const stop = watchFirstPaint(target, onShown);
    return { resize, onShown, stop };
  };

  it('reports once, a second after the first paint', () => {
    const { resize, onShown } = watch(320);
    paint();
    jest.advanceTimersByTime(999);
    expect(onShown).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onShown).toHaveBeenCalledTimes(1);
    resize(0);
    resize(320);
    paint();
    jest.advanceTimersByTime(1000);
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  it('waits for a size', () => {
    const { resize, onShown } = watch(0);
    paint();
    jest.advanceTimersByTime(1000);
    expect(onShown).not.toHaveBeenCalled();
    resize(320);
    paint();
    jest.advanceTimersByTime(1000);
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  it('does not start over for a resize that leaves a size, and can still be hidden after it', () => {
    const kept = watch(320);
    paint();
    jest.advanceTimersByTime(500);
    kept.resize(200);
    jest.advanceTimersByTime(500);
    expect(kept.onShown).toHaveBeenCalledTimes(1);

    const hidden = watch(320);
    paint();
    hidden.resize(200);
    paint();
    hidden.resize(0);
    jest.advanceTimersByTime(2000);
    expect(hidden.onShown).not.toHaveBeenCalled();
  });

  it.each([
    ['between its frames', () => jest.advanceTimersToNextFrame()],
    [
      'during the wait after its paint',
      () => {
        paint();
        jest.advanceTimersByTime(500);
      },
    ],
  ])('starts over when hidden %s', (_, until) => {
    const { resize, onShown } = watch(320);
    until();
    resize(0);
    jest.advanceTimersByTime(2000);
    expect(onShown).not.toHaveBeenCalled();
    resize(320);
    paint();
    jest.advanceTimersByTime(999);
    expect(onShown).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  it('reports nothing once stopped', () => {
    const { resize, onShown, stop } = watch(320);
    paint();
    stop();
    resize(320);
    paint();
    jest.advanceTimersByTime(1000);
    expect(onShown).not.toHaveBeenCalled();
  });
});
