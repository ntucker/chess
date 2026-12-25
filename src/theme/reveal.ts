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

/** A row's box on screen. */
export interface Measured {
  getBoundingClientRect(): Pick<DOMRect, 'top' | 'height' | 'left' | 'width'>;
}

/** What a keeper reads and moves: a scroll view, natively or on the web. */
export interface Scroller extends Measured {
  readonly scrollTop: number;
  scrollTo(options: { y: number; animated: boolean }): void;
}

/**
 * One press's keeping, shared by the scroll views around its row: a
 * learner's scroll in any of them, or the row's own going, ends it in all.
 */
interface Keeping {
  live: boolean;
}

/** A row kept in view of a scroll view, as it shows there. */
export interface Kept {
  readonly row: Measured;
  readonly keeping: Keeping;
}

/** Keeps a row in view of one scroll view and those around it (`keeperOfRows`). */
export interface Keeper {
  /** Keeps `row`, and scrolls as little as shows it whole. */
  readonly show: (row: Measured) => void;
  /** Keeps a row a scroll view inside this one keeps. */
  readonly hold: (kept: Kept) => void;
  /** Shows the kept row again, after something moved it. */
  readonly reshow: () => void;
  readonly attach: (view: Scroller | null) => void;
  /** Its scroll view's scroll event, at `y`. */
  readonly scrolled: (y: number) => void;
  /** Its scroll view's layout, `height` tall. */
  readonly resized: (height: number) => void;
  /** Lets its row go and goes back to the top, for content that starts again. */
  readonly restart: () => void;
  /** How far it and the scroll views around it are scrolled, all told: what moved their content on screen. */
  readonly scrollOffset: () => number;
}

/** What a row, or a scroll view inside, asks of the scroll view around it. */
export type RowShower = Pick<Keeper, 'show' | 'hold' | 'scrollOffset'>;

/** What a shower reads and moves: an element that scrolls. */
export type ScrollElement = Pick<HTMLElement, 'scrollTop' | 'getBoundingClientRect'>;

/**
 * Shows a row in one scroll view, once for each press's keeping, where the
 * browser's scroll anchoring holds what it shows still after that: the panel
 * around a phone's panes, on the web. A row on a page a swipe away leaves it
 * alone.
 */
export function showerOfRows(): RowShower & {
  readonly attach: (view: ScrollElement | null) => void;
} {
  let view: ScrollElement | null = null;
  let shown: Keeping | undefined;
  const show = (row: Measured) => {
    if (!view) return;
    const pane = view.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (box.height === 0 || box.left >= pane.right || box.left + box.width <= pane.left) return;
    const top = view.scrollTop;
    const y = revealOffset(
      { y: top + box.top - pane.top, height: box.height },
      { top, height: pane.height },
    );
    if (y !== undefined) view.scrollTop = y;
  };
  return {
    show,
    hold: ({ row, keeping }) => {
      if (keeping === shown) return;
      shown = keeping;
      show(row);
    },
    scrollOffset: () => view?.scrollTop ?? 0,
    attach: (instance) => {
      view = instance;
    },
  };
}

/**
 * Keeps a row in view of one scroll view, whose foot fades by `fade`, and of
 * the scroll views around it (`around`): `show` scrolls each as little as
 * shows the row whole, and it stays kept as they resize, until the learner
 * scrolls any of them. As a scroll view resizes at its top, as when a card
 * appears above it, what it shows once scrolled stays where it was on screen
 * rather than sliding with that edge; a resize at its foot, as the window's
 * moves, leaves its scroll alone.
 * Only the scroll views around the row keep it, never one beside it.
 */
export function keeperOfRows(fade: number, around?: RowShower): Keeper {
  let kept: Kept | undefined;
  let view: Scroller | null = null;
  /** Where it is scrolled to: an event's, or the last scroll asked for, which may not show yet. */
  let top = 0;
  /** Its height as last laid out. */
  let height: number | undefined;
  /** Where its top edge was then, on screen as if the views around it weren't scrolled. */
  let edge: number | undefined;
  const scrollTo = (y: number) => {
    // First, so a scroll event fired at once, inside `scrollTo`, reads as this scroll.
    top = y;
    view?.scrollTo({ y, animated: false });
  };
  /**
   * `row` where the scroll asked for takes it: a native scroll applies a
   * frame after it is asked for, and boxes show it only then.
   */
  const settled = (row: Measured): Measured => ({
    getBoundingClientRect: () => {
      const box = row.getBoundingClientRect();
      const { height, left, width } = box;
      return { top: box.top - (view ? top - view.scrollTop : 0), height, left, width };
    },
  });
  const reveal = ({ row }: Kept) => {
    if (!view) return;
    const pane = view.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    // Zero while hidden, as in a closed branch.
    if (box.height === 0) return;
    // The row's box shows the scroll applied; the viewport is where the one asked for takes it.
    const y = revealOffset(
      { y: view.scrollTop + box.top - pane.top, height: box.height },
      { top, height: pane.height - fade },
    );
    if (y !== undefined) scrollTo(y);
  };
  const hold = (next: Kept) => {
    kept = next;
    reveal(next);
    around?.hold({ keeping: next.keeping, row: settled(next.row) });
  };
  const reshow = () => {
    if (kept?.keeping.live) hold(kept);
  };
  const letGo = () => {
    if (kept) kept.keeping.live = false;
    kept = undefined;
  };
  return {
    show: (row) => {
      // A row kept before lets go in the views that held it.
      letGo();
      hold({ row, keeping: { live: true } });
    },
    hold,
    reshow,
    attach: (instance) => {
      // A keeper made again for a scroll view starts where it is; one going lets its row go.
      if (!instance) letGo();
      view = instance;
      top = instance?.scrollTop ?? 0;
      edge = undefined;
    },
    restart: () => {
      letGo();
      scrollTo(0);
    },
    scrolled: (y) => {
      // Scrolled by the learner, not to where it was asked: the row goes where they take it.
      if (Math.abs(y - top) > 1) letGo();
      top = y;
    },
    resized: (now) => {
      // The views around scrolling move its top on screen too, but resize nothing: add them back.
      const edgeNow = view
        ? view.getBoundingClientRect().top + (around?.scrollOffset() ?? 0)
        : undefined;
      const topMoved = edge === undefined || edgeNow === undefined ? 0 : edgeNow - edge;
      edge = edgeNow;
      if (now === height) return;
      height = now;
      if (topMoved !== 0 && top > 0) scrollTo(Math.max(0, top + topMoved));
      reshow();
    },
    scrollOffset: () => (view?.scrollTop ?? 0) + (around?.scrollOffset() ?? 0),
  };
}
