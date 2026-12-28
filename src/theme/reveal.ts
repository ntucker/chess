import type { LayoutRectangle } from 'react-native';

/** Where a row sits in the scrolled content. */
export type Frame = Pick<LayoutRectangle, 'y' | 'height'>;

/** The part of the content a scroll view shows: from `top`, `height` tall. */
export interface Viewport {
  top: number;
  height: number;
}

/**
 * Where to scroll so `frame` shows whole, or from its top where it is taller
 * than the viewport: the least distance, or undefined where it already shows,
 * or before the viewport has a height.
 */
export function revealOffset(frame: Frame, { top, height }: Viewport) {
  if (height <= 0) return undefined;
  if (frame.y < top) return frame.y;
  const down = Math.min(frame.y, frame.y + frame.height - height);
  return down > top ? down : undefined;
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
  /** The learner starts to drag its scroll view: lets its row go. */
  readonly dragged: () => void;
  /** Its scroll view's scroll event, at `y`. */
  readonly scrolled: (y: number) => void;
  /** Its scroll view's layout, `height` tall. */
  readonly resized: (height: number) => void;
  /** Lets its row go and goes back to the top, for content that starts again. */
  readonly restart: () => void;
  /** How far it and the scroll views around it are scrolled, all told: what moved their content on screen. */
  readonly scrollOffset: () => number;
}

/** What a row, a scroll view inside, or its content asks of the scroll view around it. */
export type RowShower = Pick<Keeper, 'show' | 'hold' | 'reshow' | 'scrollOffset'>;

/** An element that scrolls, as a keeper reads and moves it. */
export function elementScroller(
  element: Pick<HTMLElement, 'scrollTop' | 'getBoundingClientRect'>,
): Scroller {
  return {
    get scrollTop() {
      return element.scrollTop;
    },
    getBoundingClientRect: () => element.getBoundingClientRect(),
    scrollTo: ({ y }) => {
      element.scrollTop = y;
    },
  };
}

/**
 * `element` where the page lays it out, as a row to keep is measured on the
 * web: a list that rearranges glides its rows there (Silk's `MotionList`), and
 * until they land their boxes show each on its way.
 */
export function laidOut(element: HTMLElement): Measured {
  return {
    getBoundingClientRect: () => {
      const { top, height, left, width } = element.getBoundingClientRect();
      let glided = 0;
      for (let up: Element | null = element; up; up = up.parentElement) {
        // "none", "12px" (across alone) or "0px -40px"
        glided += parseFloat(getComputedStyle(up).translate?.split(' ')[1]) || 0;
      }
      return { top: top - glided, height, left, width };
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
 *
 * `live` says its positions and boxes show each scroll at once, as the web's
 * do, rather than some frames later, as native ones do. It then reads where
 * its scroll view is, which the browser moves too (scroll anchoring, or
 * content that shrinks), and leaves a row on a page a swipe away alone.
 */
export function keeperOfRows(fade: number, around?: RowShower, live = false): Keeper {
  let kept: Kept | undefined;
  let view: Scroller | null = null;
  /** Where it is scrolled to: an event's, or the last scroll asked for, which may not show yet. */
  let top = 0;
  /** Its height as last laid out. */
  let height: number | undefined;
  /** Where its top edge was then, on screen as if the views around it weren't scrolled. */
  let edge: number | undefined;
  /** The frame waited for while a native scroll settles where it was asked to go. */
  let settling: number | undefined;
  const readTop = () => {
    if (live && view) top = view.scrollTop;
  };
  const scrollTo = (y: number) => {
    // First, so a scroll event fired at once, inside `scrollTo`, reads as this scroll.
    top = y;
    view?.scrollTo({ y, animated: false });
    readTop();
    if (!live && kept?.keeping.live) askAgain();
  };
  /**
   * Android runs a scroll before it draws an update from the same frame, so one
   * to a row that has just made the content taller stops at the old content's
   * end: ask again once that frame is drawn, and wait one more for the event
   * of the first.
   */
  const askAgain = () => {
    if (settling !== undefined) cancelAnimationFrame(settling);
    settling = requestAnimationFrame(() => {
      // Not once the row was let go. A row kept since still needs it: it was measured where this goes.
      if (kept?.keeping.live) view?.scrollTo({ y: top, animated: false });
      settling = requestAnimationFrame(() => {
        settling = undefined;
      });
    });
  };
  /**
   * `row` where the scroll asked for takes it: a native scroll applies a
   * frame after it is asked for, and boxes show it only then.
   */
  const settled = (row: Measured): Measured => ({
    getBoundingClientRect: () => {
      const box = row.getBoundingClientRect();
      const coming = view ? top - view.scrollTop : 0;
      return { top: box.top - coming, height: box.height, left: box.left, width: box.width };
    },
  });
  const reveal = ({ row }: Kept) => {
    if (!view) return;
    readTop();
    const pane = view.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    // Zero while hidden, as in a closed branch.
    if (box.height === 0) return;
    if (live && (box.left >= pane.left + pane.width || box.left + box.width <= pane.left)) return;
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
    dragged: letGo,
    scrolled: (y) => {
      // On its way to where it was asked to go, perhaps cut short: not the learner's.
      if (settling !== undefined && kept?.keeping.live) return;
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
      readTop();
      if (topMoved !== 0 && top > 0) scrollTo(Math.max(0, top + topMoved));
      reshow();
    },
    scrollOffset: () => (view?.scrollTop ?? 0) + (around?.scrollOffset() ?? 0),
  };
}
