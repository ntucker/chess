import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, type ComponentRef, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Text, View } from 'react-native';

import { FadingScroll, NarrowScroll, useAppearInView } from './Narrow';

// Jest can't load a stylesheet.
jest.mock('@/theme/narrow.css', () => ({}));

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

describe('useAppearInView', () => {
  let laidOut: () => void;

  function Row() {
    const [row, onLayout] = useAppearInView();
    laidOut = onLayout;
    return <View ref={row} testID="row" />;
  }

  /** Puts an element at `top`, `height` tall, which jsdom has no layout to do. */
  const place = (id: string, top: () => number, height: number) => {
    const element = container.querySelector<HTMLElement>(`[data-testid='${id}']`)!;
    element.getBoundingClientRect = () => new DOMRect(0, top(), 300, height);
    return element;
  };

  it('scrolls to the row as it appears, and not again once the learner scrolls away', () => {
    act(() =>
      root.render(
        <NarrowScroll part="paged-program">
          <Row />
        </NarrowScroll>,
      ),
    );
    const panel = container.firstElementChild as HTMLElement;
    panel.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
    let y = 250;
    place('row', () => y - panel.scrollTop, 30);
    laidOut();
    expect(panel.scrollTop).toBe(80);
    // The row resizes, lower down: still kept.
    y = 270;
    laidOut();
    expect(panel.scrollTop).toBe(100);
    panel.scrollTop = 0;
    act(() => void panel.dispatchEvent(new Event('scroll')));
    laidOut();
    expect(panel.scrollTop).toBe(0);
  });

  it('shows the whole view it is given from its top, where that is too tall', () => {
    function Whole() {
      const whole = useRef<ComponentRef<typeof View>>(null);
      const [, onLayout] = useAppearInView(whole);
      laidOut = onLayout;
      return <View ref={whole} testID="whole" />;
    }
    act(() =>
      root.render(
        <NarrowScroll part="paged-program">
          <Whole />
        </NarrowScroll>,
      ),
    );
    const panel = container.firstElementChild as HTMLElement;
    panel.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
    place('whole', () => 90 - panel.scrollTop, 900);
    laidOut();
    expect(panel.scrollTop).toBe(90);
  });
});
