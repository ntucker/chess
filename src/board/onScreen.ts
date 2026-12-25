// The board in its element on the page: how it draws right there with no size or
// once turned around, and when its first paint surely shows.

import type { Api } from '@lichess-org/chessground/api';
import type { Dom } from '@lichess-org/chessground/types';

const isSized = ({ width, height }: DOMRectReadOnly) => width > 0 && height > 0;

/** Stands in for a board with no size, where nothing shows: only that it is square matters. */
const SQUARE = { left: 0, top: 0, width: 8, height: 8 } as DOMRectReadOnly;

/**
 * Has `board` draw right in two cases chessground alone draws wrong, through
 * its `state.dom`, which it makes anew each time the board turns around:
 *
 * - With no size: `measureUnsizedAsSquare`.
 * - Turned around with a redraw still queued: that redraw is for the old
 *   elements, yet it notes the new arrows as drawn, so the ones on show would
 *   keep theirs. Without its arrows' element, it draws and notes none.
 */
export function mendDrawing({ state }: Api) {
  let dom = measureUnsizedAsSquare(state.dom);
  Object.defineProperty(state, 'dom', {
    get: () => dom,
    set: (next: Dom) => {
      delete dom.elements.shapes;
      dom = measureUnsizedAsSquare(next);
    },
  });
}

/**
 * Has a board measure itself as a square while its element has no size, where
 * chessground would draw its arrows at NaN: under a covering screen, or in a
 * web view still laying out. Arrows only follow the board's proportions, so on
 * a square they come out as they will show, and chessground's own resize
 * observer places the pieces again once the board has a size. A piece still
 * sliding is placed by a frame that runs before that observer, so the size of
 * the element around the board stands in for the board's as soon as there is
 * one.
 */
function measureUnsizedAsSquare(dom: Dom): Dom {
  const measure = dom.bounds;
  const measureOrSquare = () => {
    const board = measure();
    if (isSized(board)) return board;
    const around = dom.elements.wrap.getBoundingClientRect();
    return isSized(around) ? around : SQUARE;
  };
  dom.bounds = Object.assign(measureOrSquare, { clear: measure.clear });
  return dom;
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
