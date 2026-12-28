import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import {
  elementScroller,
  keeperOfRows,
  type Measured,
  revealOffset,
  type Scroller,
} from './reveal';

describe('revealOffset', () => {
  const viewport = { top: 100, height: 60 };

  it('scrolls a row above the viewport to its top', () => {
    expect(revealOffset({ y: 80, height: 30 }, viewport)).toBe(80);
  });

  it('scrolls a row below the viewport just far enough to show its bottom', () => {
    expect(revealOffset({ y: 150, height: 30 }, viewport)).toBe(120);
  });

  it('shows a row taller than the viewport from its top', () => {
    expect(revealOffset({ y: 150, height: 90 }, viewport)).toBe(150);
    expect(revealOffset({ y: 100, height: 90 }, viewport)).toBeUndefined();
  });

  it('leaves a row that already shows whole', () => {
    expect(revealOffset({ y: 110, height: 30 }, viewport)).toBeUndefined();
  });

  it('waits for the viewport to have a height', () => {
    expect(revealOffset({ y: 150, height: 30 }, { top: 0, height: 0 })).toBeUndefined();
  });
});

/** Where a scroll view and its rows lie across the screen. */
const ACROSS = { left: 10, width: 370 };

/**
 * A scroll view on screen from `top` (its edge), `height` tall, and a row at
 * content offset `y` in it: their boxes follow its scroll as a browser's do.
 * A `late` one applies a scroll asked for only once it `settle`s, as native does;
 * `onScroll` hears each scroll asked for at once.
 */
function pane(edge: number, height: number, late = false, onScroll?: (y: number) => void) {
  let asked: number | undefined;
  const view: Scroller & { edge: number; height: number; scrollTop: number; settle(): void } = {
    edge,
    height,
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: view.edge, height: view.height, ...ACROSS }),
    scrollTo: ({ y }) => {
      if (late) asked = y;
      else view.scrollTop = y;
      onScroll?.(y);
    },
    settle: () => {
      if (asked !== undefined) view.scrollTop = asked;
      asked = undefined;
    },
  };
  const row = (y: number, rowHeight = 30): Measured => ({
    getBoundingClientRect: () => ({
      top: view.edge + y - view.scrollTop,
      height: rowHeight,
      ...ACROSS,
    }),
  });
  return { view, row };
}

// A native keeper asks for a scroll again a frame later, and takes no scroll for the learner's until then.
beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('keeperOfRows', () => {
  const FADE = 20;

  it('shows a kept row whole, clear of the faded foot', () => {
    const { view, row } = pane(500, 200);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.show(row(400));
    // Its bottom (430) at the fade's edge (180 of 200 shown).
    expect(view.scrollTop).toBe(250);
  });

  it('goes back to the top for new content, letting its row go', () => {
    const asked: number[] = [];
    const { view, row } = pane(500, 200, false, (y) => asked.push(y));
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.resized(200);
    keeper.show(row(400));
    keeper.restart();
    jest.runAllTimers();
    // Once each: neither is asked for again.
    expect(asked).toEqual([250, 0]);
    // The row let go: a resize no longer scrolls to it.
    keeper.resized(150);
    expect(view.scrollTop).toBe(0);
  });

  it('holds what it shows still on screen as a card above shrinks it, keeping the row whole', () => {
    const { view, row } = pane(500, 200);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.resized(200);
    view.scrollTop = 100;
    keeper.scrolled(100);
    const pressed = row(250);
    keeper.show(pressed);
    const before = pressed.getBoundingClientRect().top;
    // A 60px card: the edge moves down, the pane shrinks.
    view.edge = 560;
    view.height = 140;
    keeper.resized(140);
    expect(pressed.getBoundingClientRect().top).toBe(before);
    // A row near the top: kept at the new edge.
    const top = row(110);
    keeper.show(top);
    view.edge = 600;
    view.height = 100;
    keeper.resized(100);
    expect(top.getBoundingClientRect().top).toBe(600);
  });

  it('measures the row where it shows while a scroll asked for is on its way', () => {
    const { view, row } = pane(500, 200, true);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.resized(200);
    view.scrollTop = 100;
    keeper.scrolled(100);
    const pressed = row(250);
    keeper.show(pressed);
    const top = row(110);
    const before = pressed.getBoundingClientRect().top;
    // A 60px card: the scroll that holds the row still applies after the reshow.
    view.edge = 560;
    view.height = 140;
    keeper.resized(140);
    view.settle();
    expect(pressed.getBoundingClientRect().top).toBe(before);
    // A row near the top: at the new edge rather than left above it.
    keeper.show(top);
    view.settle();
    view.edge = 600;
    view.height = 100;
    keeper.resized(100);
    view.settle();
    expect(top.getBoundingClientRect().top).toBe(600);
  });

  it('asks again for a scroll the drawn content cut short, keeping the row', () => {
    const { view, row } = pane(500, 200, true);
    // Android draws the content the row made taller a frame after the scroll: it ends at 210 until then.
    let end = 210;
    const settle = () => {
      view.settle();
      view.scrollTop = Math.min(view.scrollTop, end);
      keeper.scrolled(view.scrollTop);
    };
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.resized(200);
    keeper.show(row(400));
    settle();
    expect(view.scrollTop).toBe(210);
    end = 400;
    jest.runOnlyPendingTimers();
    settle();
    expect(view.scrollTop).toBe(250);
    // Still kept: a shrink shows it again.
    view.height = 180;
    keeper.resized(180);
    settle();
    expect(view.scrollTop).toBe(270);
  });

  it('asks again for the offset a row kept since fits at too', () => {
    const { view, row } = pane(0, 500);
    const keeper = keeperOfRows(0);
    keeper.attach(view);
    keeper.show(row(550));
    expect(view.scrollTop).toBe(80);
    // Cut short, at an offset that cuts off a second row, which fits at the first's.
    view.scrollTop = 40;
    keeper.show(row(540));
    jest.runAllTimers();
    expect(view.scrollTop).toBe(80);
  });

  it('leaves the view to a drag that starts before it asks again', () => {
    const { view, row } = pane(500, 200);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.show(row(400));
    keeper.dragged();
    view.scrollTop = 100;
    keeper.scrolled(100);
    jest.runAllTimers();
    keeper.reshow();
    expect(view.scrollTop).toBe(100);
  });

  it('keeps the row through its own scroll, whose event may come at once', () => {
    const keeper = keeperOfRows(FADE);
    const { view, row } = pane(500, 200, false, (y) => keeper.scrolled(y));
    keeper.attach(view);
    keeper.resized(200);
    view.scrollTop = 100;
    keeper.scrolled(100);
    keeper.show(row(50));
    view.edge = 560;
    view.height = 140;
    keeper.resized(140);
    // Shown again at its own offset (50), not left where the resize scrolled (110).
    expect(view.scrollTop).toBe(50);
  });

  it('holds still as the window takes its foot away', () => {
    const { view } = pane(500, 300);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.resized(300);
    view.scrollTop = 100;
    keeper.scrolled(100);
    // The window 100 shorter, the view's foot with it; then a 40px card above it.
    view.height = 200;
    keeper.resized(200);
    expect(view.scrollTop).toBe(100);
    view.edge = 540;
    view.height = 160;
    keeper.resized(160);
    expect(view.scrollTop).toBe(140);
  });

  it('lets the row go once the learner scrolls', () => {
    const { view, row } = pane(500, 200);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.resized(200);
    keeper.show(row(400));
    // Its own scroll's event keeps it: a shrink shows it again.
    keeper.scrolled(view.scrollTop);
    view.edge = 520;
    view.height = 180;
    keeper.resized(180);
    expect(view.scrollTop).toBe(270);
    jest.runAllTimers();
    view.scrollTop = 900;
    keeper.scrolled(900);
    view.edge = 570;
    view.height = 130;
    keeper.resized(130);
    // Held still, not back to the row.
    expect(view.scrollTop).toBe(950);
  });

  it('shows the row in the scroll view around it too, which a scroll in either lets go', () => {
    const outer = pane(0, 500);
    const inner = pane(400, 200);
    const around = keeperOfRows(0);
    around.attach(outer.view);
    const keeper = keeperOfRows(FADE, around);
    keeper.attach(inner.view);
    // A row whose pane runs past the panel's foot.
    keeper.show(inner.row(150));
    expect(outer.view.scrollTop).toBe(80);
    // The learner scrolls the panel: the pane, shrinking at its top, holds still rather than show the row.
    outer.view.scrollTop = 0;
    around.scrolled(0);
    inner.view.scrollTop = 10;
    keeper.scrolled(10);
    keeper.resized(200);
    inner.view.edge = 500;
    inner.view.height = 100;
    keeper.resized(100);
    jest.runAllTimers();
    expect(inner.view.scrollTop).toBe(110);
    expect(outer.view.scrollTop).toBe(0);
  });

  it('shows the views around the row where the scroll asked for of the one inside takes it', () => {
    const outer = pane(0, 500, true);
    const inner = pane(400, 200, true);
    const around = keeperOfRows(0);
    around.attach(outer.view);
    const keeper = keeperOfRows(FADE, around);
    keeper.attach(inner.view);
    keeper.show(inner.row(300));
    inner.view.settle();
    outer.view.settle();
    // The pane brings the row to its fade's edge (150); the panel shows the pane's foot (80).
    expect([inner.view.scrollTop, outer.view.scrollTop]).toEqual([150, 80]);
  });

  it('tells its top edge moving from the views around it scrolling', () => {
    const outer = pane(0, 500);
    const inner = pane(400, 200);
    const around = keeperOfRows(0);
    around.attach(outer.view);
    const keeper = keeperOfRows(FADE, around);
    keeper.attach(inner.view);
    keeper.resized(200);
    inner.view.scrollTop = 100;
    keeper.scrolled(100);
    // The panel scrolled 120 takes the pane up; then its foot moves.
    outer.view.scrollTop = 120;
    around.scrolled(120);
    inner.view.edge = 280;
    inner.view.height = 140;
    keeper.resized(140);
    expect(inner.view.scrollTop).toBe(100);
  });

  it('keeps a row only in the scroll views around it, not one beside it', () => {
    const outer = pane(0, 500);
    const around = keeperOfRows(0);
    around.attach(outer.view);
    const guide = pane(300, 200);
    const keeper = keeperOfRows(FADE, around);
    keeper.attach(guide.view);
    const beside = pane(300, 200);
    const other = keeperOfRows(FADE, around);
    other.attach(beside.view);
    other.resized(200);
    keeper.show(guide.row(400));
    beside.view.height = 100;
    other.resized(100);
    expect(beside.view.scrollTop).toBe(0);
  });

  it('stops at the start when a card above goes and the view grows', () => {
    const { view } = pane(500, 200);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.resized(200);
    view.scrollTop = 30;
    keeper.scrolled(30);
    view.edge = 400;
    view.height = 300;
    keeper.resized(300);
    expect(view.scrollTop).toBe(0);
  });

  it('lets the row go once its scroll view goes, so a later resize leaves the scroll', () => {
    const { view, row } = pane(500, 200);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.resized(200);
    keeper.show(row(110));
    keeper.attach(null);
    keeper.attach(view);
    view.height = 100;
    keeper.resized(100);
    // Not scrolled to the row (60).
    expect(view.scrollTop).toBe(0);
  });

  it('skips a hidden row', () => {
    const { view } = pane(500, 200);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.show({ getBoundingClientRect: () => ({ top: 0, height: 0, ...ACROSS }) });
    expect(view.scrollTop).toBe(0);
  });

  it('starts where a scroll view already is', () => {
    const { view, row } = pane(500, 200);
    view.scrollTop = 300;
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.show(row(350));
    expect(view.scrollTop).toBe(300);
  });
});

describe('a live keeper', () => {
  const FADE = 20;

  it('reads where content that shrank left its scroll view', () => {
    const { view, row } = pane(500, 200);
    const keeper = keeperOfRows(FADE, undefined, true);
    keeper.attach(view);
    keeper.resized(200);
    const pressed = row(600);
    keeper.show(pressed);
    // A branch above the row folds: the browser stops the scroll (450) at the content's new end, before its event.
    view.scrollTop = 100;
    keeper.show(row(300));
    // As little as shows it, not to its top.
    expect(view.scrollTop).toBe(150);
  });

  it('keeps its row as scroll anchoring moves it, until the learner scrolls', () => {
    const { view, row } = pane(500, 200);
    const keeper = keeperOfRows(0, undefined, true);
    keeper.attach(view);
    const kept = { row: row(300), keeping: { live: true } };
    keeper.hold(kept);
    // Scroll anchoring makes up for a card above the row, which the pane around it shows again before the event.
    view.scrollTop += 40;
    keeper.hold(kept);
    keeper.scrolled(view.scrollTop);
    expect(kept.keeping.live).toBe(true);
    view.scrollTop = 0;
    keeper.scrolled(0);
    expect(kept.keeping.live).toBe(false);
  });

  it('shows the row in the live view around it again as that one resizes', () => {
    const outer = pane(0, 500);
    const inner = pane(400, 200);
    // The pane moves up as the panel scrolls.
    let paneY = 400;
    Object.defineProperty(inner.view, 'edge', { get: () => paneY - outer.view.scrollTop });
    const around = keeperOfRows(0, undefined, true);
    around.attach(outer.view);
    const keeper = keeperOfRows(FADE, around, true);
    keeper.attach(inner.view);
    keeper.show(inner.row(300));
    expect([inner.view.scrollTop, outer.view.scrollTop]).toEqual([150, 80]);
    // A 50px card above the pane, which stays as tall.
    paneY = 450;
    around.reshow();
    expect([inner.view.scrollTop, outer.view.scrollTop]).toEqual([150, 130]);
  });

  it('leaves a row on a page a swipe away', () => {
    const { view } = pane(500, 200);
    const keeper = keeperOfRows(0, undefined, true);
    keeper.attach(view);
    keeper.show({ getBoundingClientRect: () => ({ top: 750, height: 30, left: 390, width: 370 }) });
    expect(view.scrollTop).toBe(0);
  });
});

describe('elementScroller', () => {
  it('scrolls its element', () => {
    const element = { scrollTop: 10, getBoundingClientRect: () => ({}) as DOMRect };
    const scroller = elementScroller(element);
    scroller.scrollTo({ y: 30, animated: false });
    expect([element.scrollTop, scroller.scrollTop]).toEqual([30, 30]);
  });
});
