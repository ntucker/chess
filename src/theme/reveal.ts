import type { LayoutRectangle } from 'react-native';

/** Where a row sits in the scrolled content. */
export type Frame = Pick<LayoutRectangle, 'y' | 'height'>;

/** The part of the content a scroll view shows: from `top`, `height` tall. */
export interface Viewport {
  top: number;
  height: number;
}

/**
 * Where to scroll so `frame` shows whole: the least distance, or undefined
 * where it already shows, or before the viewport has a height.
 */
export function revealOffset(frame: Frame, { top, height }: Viewport) {
  if (height <= 0) return undefined;
  if (frame.y < top) return frame.y;
  const bottom = frame.y + frame.height;
  if (bottom > top + height) return bottom - height;
  return undefined;
}

/** What a keeper reads and moves: a scroll view, natively or on the web. */
export interface Scroller {
  readonly scrollTop: number;
  getBoundingClientRect(): Pick<DOMRect, 'top' | 'height'>;
  scrollTo(options: { y: number; animated: boolean }): void;
}

/** A row's box on screen. */
export interface Measured {
  getBoundingClientRect(): Pick<DOMRect, 'top' | 'height'>;
}

/** The row kept in view, shared by a scroll view and the ones inside it. */
interface Kept {
  row?: Measured;
}

/** Keeps a row in view of one scroll view and those around it (`keeperOfRows`). */
export interface Keeper {
  readonly kept: Kept;
  /** Keeps `row`, and scrolls as little as shows it whole. */
  readonly show: (row: Measured) => void;
  /** Shows the kept row again, after something moved it. */
  readonly reshow: () => void;
  readonly attach: (view: Scroller | null) => void;
  /** Its scroll view's scroll event, at `y`. */
  readonly scrolled: (y: number) => void;
  /** Its scroll view's layout, `height` tall. */
  readonly resized: (height: number) => void;
}

/**
 * Keeps a row in view of one scroll view, whose foot fades by `fade`, and of
 * the scroll views around it (`around`): `show` scrolls each as little as
 * shows the row whole, and it stays kept as they resize, until the learner
 * scrolls any of them. A scroll view fills the page down to its foot, so it
 * resizes at its top, as when a card appears above it: once scrolled, what
 * it shows stays where it was on screen rather than sliding with that edge.
 */
export function keeperOfRows(fade: number, around?: Keeper): Keeper {
  const kept: Kept = around?.kept ?? {};
  let view: Scroller | null = null;
  /** Where it is scrolled to: an event's, or the last scroll asked for, which comes before its event. */
  let top = 0;
  /** Its height as last laid out. */
  let height: number | undefined;
  const scrollTo = (y: number) => {
    view?.scrollTo({ y, animated: false });
    top = y;
  };
  const reveal = (row: Measured) => {
    if (!view) return;
    const pane = view.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    // Zero while hidden, as in a closed branch.
    if (box.height === 0) return;
    const y = revealOffset(
      { y: top + box.top - pane.top, height: box.height },
      { top, height: pane.height - fade },
    );
    if (y !== undefined) scrollTo(y);
  };
  const show = (row: Measured) => {
    kept.row = row;
    reveal(row);
    around?.show(row);
  };
  const reshow = () => {
    if (kept.row) show(kept.row);
  };
  return {
    kept,
    show,
    reshow,
    attach: (instance: Scroller | null) => {
      view = instance;
      // A keeper made again for a scroll view starts where it is.
      top = instance?.scrollTop ?? 0;
    },
    scrolled: (y: number) => {
      // Scrolled by the learner, not to where it was asked: the row goes where they take it.
      if (Math.abs(y - top) > 1) kept.row = undefined;
      top = y;
    },
    resized: (now: number) => {
      if (height !== undefined && top > 0) scrollTo(Math.max(0, top + height - now));
      height = now;
      reshow();
    },
  };
}
