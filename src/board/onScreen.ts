// What the board needs to know about its element on the page: whether it has a
// size to draw in, and when its first paint surely shows.

/**
 * Reports whether `target` has a size: at once, and after each resize. A
 * screen left underneath stays mounted but hidden, where it has none. Resize
 * observers hear in the order they were made, so one made before this has
 * already measured `target` when a resize is reported. Returns a function that
 * stops.
 */
export function watchSize(target: Element, report: (sized: boolean) => void): () => void {
  const isSized = ({ width, height }: DOMRectReadOnly) => width > 0 && height > 0;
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
