import { describe, expect, it } from '@jest/globals';

import { keeperOfRows, type Measured, revealOffset, type Scroller } from './reveal';

describe('revealOffset', () => {
  const viewport = { top: 100, height: 60 };

  it('scrolls a row above the viewport to its top', () => {
    expect(revealOffset({ y: 80, height: 30 }, viewport)).toBe(80);
  });

  it('scrolls a row below the viewport just far enough to show its bottom', () => {
    expect(revealOffset({ y: 150, height: 30 }, viewport)).toBe(120);
  });

  it('leaves a row that already shows whole', () => {
    expect(revealOffset({ y: 110, height: 30 }, viewport)).toBeUndefined();
  });

  it('waits for the viewport to have a height', () => {
    expect(revealOffset({ y: 150, height: 30 }, { top: 0, height: 0 })).toBeUndefined();
  });
});

/**
 * A scroll view on screen from `top` (its edge), `height` tall, and a row at
 * content offset `y` in it: their boxes follow its scroll as a browser's do.
 */
function pane(edge: number, height: number) {
  const view: Scroller & { edge: number; height: number; scrollTop: number } = {
    edge,
    height,
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: view.edge, height: view.height }),
    scrollTo: ({ y }) => {
      view.scrollTop = y;
    },
  };
  const row = (y: number, rowHeight = 30): Measured => ({
    getBoundingClientRect: () => ({ top: view.edge + y - view.scrollTop, height: rowHeight }),
  });
  return { view, row };
}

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
    // The learner scrolls the panel: the pane, shrinking, holds still rather than show the row.
    outer.view.scrollTop = 0;
    around.scrolled(0);
    inner.view.scrollTop = 10;
    keeper.scrolled(10);
    keeper.resized(200);
    inner.view.height = 100;
    keeper.resized(100);
    expect(inner.view.scrollTop).toBe(110);
    expect(outer.view.scrollTop).toBe(0);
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

  it('skips a hidden row', () => {
    const { view } = pane(500, 200);
    const keeper = keeperOfRows(FADE);
    keeper.attach(view);
    keeper.show({ getBoundingClientRect: () => ({ top: 0, height: 0 }) });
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
