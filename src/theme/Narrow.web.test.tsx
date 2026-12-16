import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Text } from 'react-native';

import { FadingScroll } from './Narrow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (startOver: string, text: string) =>
  act(() =>
    root.render(
      <FadingScroll startOver={startOver}>
        <Text>{text}</Text>
      </FadingScroll>,
    ),
  );

/** The scroll view's element: the first that scrolls. */
const scroller = () =>
  [...container.querySelectorAll<HTMLElement>('*')].find(
    (element) => getComputedStyle(element).overflowY === 'auto',
  )!;

describe('FadingScroll', () => {
  it('stays where it is scrolled to as its content changes, and goes back to the top for new content', () => {
    render('a', 'first');
    scroller().scrollTop = 120;
    render('a', 'first, a branch folded');
    expect(scroller().scrollTop).toBe(120);
    render('b', 'second');
    expect(scroller().scrollTop).toBe(0);
  });
});
