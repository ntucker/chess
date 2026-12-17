import { describe, expect, it } from '@jest/globals';
import { SilkProvider, Text } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { View } from 'react-native';

import { themes } from '@/theme/theme';

import { CutTextReveal } from './CutTextReveal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORDS = 'Leads to Greedy grab on h6';

// jsdom has no ResizeObserver; the text's size never changes here.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

/** A page with text cut to a line, and other text, laid out `cut` or not as the browser would. */
function render() {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <View>
          <Text role="caption" numberOfLines={1} testID="cut">
            <Text>{WORDS}</Text>
          </Text>
          <Text role="caption" testID="whole">
            Fits
          </Text>
        </View>
        <CutTextReveal />
      </SilkProvider>,
    ),
  );
  const text = host.querySelector<HTMLElement>('[data-testid="cut"]')!;
  text.getBoundingClientRect = () => ({ left: 50, top: 100, width: 120 }) as DOMRect;
  return {
    lay(width: { scroll: number; client: number }) {
      Object.defineProperty(text, 'scrollWidth', { value: width.scroll, configurable: true });
      Object.defineProperty(text, 'clientWidth', { value: width.client, configurable: true });
    },
    /** A pointer of `pointerType` coming onto `target`: its words, or the other text. */
    point(target: 'words' | 'other', pointerType: string) {
      const node =
        target === 'words' ? text.firstElementChild! : host.querySelector('[data-testid="whole"]')!;
      // jsdom has no PointerEvent: a mouse event that carries the pointer's type.
      const event = new MouseEvent('pointerover', { bubbles: true });
      act(() => {
        node.dispatchEvent(Object.assign(event, { pointerType }));
      });
    },
    end() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** The whole text's box over the page, if it shows. */
const box = () =>
  [...document.body.children].find(
    (node): node is HTMLElement => !!node.getAttribute('aria-hidden'),
  );
const whole = () => box()?.textContent;

describe('CutTextReveal', () => {
  it('shows cut text whole over the page while a mouse rests on it', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse');
    expect(whole()).toBe(WORDS);
    // Its words where the cut text's are, at least as wide (jsdom draws no surface around them).
    const { left, top, minWidth } = box()!.style;
    expect({ left, top, minWidth }).toEqual({ left: '50px', top: '100px', minWidth: '120px' });
    page.point('other', 'mouse');
    expect(whole()).toBeUndefined();
    page.end();
  });

  it('shows nothing more of text that fits', () => {
    const page = render();
    page.lay({ scroll: 120, client: 120 });
    page.point('words', 'mouse');
    expect(whole()).toBeUndefined();
    page.end();
  });

  it('shows nothing more for a touch, which has no resting mouse', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'touch');
    expect(whole()).toBeUndefined();
    page.end();
  });

  it('hides the whole text when the page scrolls under it', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse');
    act(() => {
      document.dispatchEvent(new Event('scroll'));
    });
    expect(whole()).toBeUndefined();
    page.end();
  });
});
