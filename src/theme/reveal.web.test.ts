import { expect, it } from '@jest/globals';

import { keeperOfRows, laidOut } from './reveal';

it('keeps a row where the page lays it out while its list glides it there', () => {
  // A list whose row lies 60 down its content, in a pane at 100.
  const item = document.createElement('div');
  const row = document.createElement('div');
  item.append(row);
  document.body.append(item);
  let scrollTop = 0;
  let height = 80;
  const view = {
    get scrollTop() {
      return scrollTop;
    },
    getBoundingClientRect: () => ({ top: 100, height, left: 0, width: 300 }),
    scrollTo: ({ y }: { y: number }) => {
      scrollTop = y;
    },
  };
  let glided = 0;
  row.getBoundingClientRect = () =>
    ({ top: 100 + 60 - scrollTop + glided, height: 120, left: 0, width: 300 }) as DOMRect;

  const keeper = keeperOfRows(0, undefined, true);
  keeper.attach(view);
  keeper.resized(height);
  keeper.show(laidOut(row));
  expect(scrollTop).toBe(60);
  // The pane grows as the row opens, while the row still shows where it was before the scroll.
  glided = 60;
  item.style.translate = '0px 60px';
  height = 110;
  keeper.resized(height);
  expect(scrollTop).toBe(60);
  glided = 0;
  // A glide across alone, and one that has landed.
  for (const translate of ['12px', 'none']) {
    item.style.translate = translate;
    expect(laidOut(row).getBoundingClientRect().top).toBe(100);
  }
});
