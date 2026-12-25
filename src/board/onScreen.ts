// What the board needs to know about its element on the page: whether it has a
// size to draw in, and when its first paint surely shows.

import type { Api } from '@lichess-org/chessground/api';
import type { Dom } from '@lichess-org/chessground/types';

const isSized = ({ width, height }: DOMRectReadOnly) => width > 0 && height > 0;

/** Stands in for a board with no size, where nothing shows: only that it is square matters. */
const SQUARE = { left: 0, top: 0, width: 8, height: 8 } as DOMRectReadOnly;

/**
 * Has `board` measure itself as a square while its element has no size. A
 * screen left underneath another stays mounted but hidden, and a web view
 * still laying out has no height: chessground would draw its arrows there at
 * NaN. With a square it draws them as they will show, since they only follow
 * the board's proportions, and its own resize observer places the pieces
 * again once the board has a size. It leaves out a piece still sliding, which
 * a frame places before the observer runs, so once the element around the
 * board has a size, that one counts. Chessground measures through
 * `state.dom`, and makes a new one each time the board turns around.
 */
export function measureUnsizedAsSquare({ state }: Api) {
  const withSquare = (dom: Dom) => {
    const measure = dom.bounds;
    const measureOrSquare = () => {
      const board = measure();
      if (isSized(board)) return board;
      const around = dom.elements.wrap.getBoundingClientRect();
      return isSized(around) ? around : SQUARE;
    };
    dom.bounds = Object.assign(measureOrSquare, { clear: measure.clear });
    return dom;
  };
  let dom = withSquare(state.dom);
  Object.defineProperty(state, 'dom', {
    get: () => dom,
    set: (next: Dom) => {
      dom = withSquare(next);
    },
  });
}

/**
 * Reports whether `target` has a size: at once, and after each resize.
 * Returns a function that stops.
 */
export function watchSize(target: Element, report: (sized: boolean) => void): () => void {
  report(isSized(target.getBoundingClientRect()));
  const resizes = new ResizeObserver(([entry]) => report(isSized(entry.contentRect)));
  resizes.observe(target);
  return () => resizes.disconnect();
}

/** How long after a paint it surely shows: Android's web view took up to ~0.5 s (#255). */
const SHOWN_MS = 1000;

/**
 * Calls `onShown` once, when what is drawn in `target` has painted at a size
 * and surely shows. Hidden before then, it starts over when `target` next has
 * a size. Returns a function that stops.
 */
export function watchFirstPaint(target: Element, onShown: () => void): () => void {
  let waiting = false;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = () => {
    waiting = true;
    // A frame's callbacks run before it paints, so the second frame's run
    // after the first's paint.
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        timer = setTimeout(() => {
          stop();
          onShown();
        }, SHOWN_MS);
      });
    });
  };
  const cancel = () => {
    waiting = false;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
  const stopSize = watchSize(target, (sized) => {
    if (!sized) cancel();
    else if (!waiting) start();
  });
  const stop = () => {
    cancel();
    stopSize();
  };
  return stop;
}
