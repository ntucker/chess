import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { FLOATING_Z_INDEX, SilkProvider, Text } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { View } from 'react-native';

import { themes } from '@/theme/theme';

import { CutTextReveal } from './CutTextReveal';
import { pointer } from './lesson/pointing.fixture';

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
  /** A pointer coming onto `target` (its words, or the other text). */
  const over = (target: 'words' | 'other', pointerType = 'mouse', buttons = 0) =>
    pointer(
      target === 'words' ? text.firstElementChild! : host.querySelector('[data-testid="whole"]')!,
      'pointerover',
      pointerType,
      buttons,
    );
  return {
    text,
    lay(width: { scroll: number; client: number }, height = { scroll: 16, client: 16 }) {
      const sizes = {
        scrollWidth: width.scroll,
        clientWidth: width.client,
        scrollHeight: height.scroll,
        clientHeight: height.client,
      };
      for (const [name, value] of Object.entries(sizes)) {
        Object.defineProperty(text, name, { value, configurable: true });
      }
    },
    /**
     * A pointer of `pointerType` coming onto `target` (its words, or the other
     * text), with `buttons` held, and resting there for `ms`.
     */
    point(target: 'words' | 'other', pointerType: string, { buttons = 0, ms = 250 } = {}) {
      over(target, pointerType, buttons);
      act(() => {
        jest.advanceTimersByTime(ms);
      });
    },
    over,
    end() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

// The surface's border and padding: its words start 5px in and 3px down from its box.
const getRect = HTMLElement.prototype.getBoundingClientRect;
HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
  if (this === box()) return { left: 0, top: 0, width: 0 } as DOMRect;
  if (this === box()?.firstElementChild?.firstElementChild) {
    return { left: 5, top: 3, width: 0 } as DOMRect;
  }
  return getRect.call(this);
};

/** The whole text's box over the page, if it shows. */
const box = () =>
  [...document.body.children].find(
    (node): node is HTMLElement => !!node.getAttribute('aria-hidden'),
  );
const whole = () => box()?.textContent;

describe('CutTextReveal', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows cut text whole over the page while a mouse rests on it', async () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse');
    expect(whole()).toBe(WORDS);
    // A copy that repeats none of the text's names.
    expect(box()!.querySelector('[data-testid]')).toBeNull();
    // Its words where the cut text's are, past the surface around them, at least as wide.
    const { left, top, minWidth } = box()!.style;
    expect({ left, top, minWidth }).toEqual({ left: '45px', top: '97px', minWidth: '130px' });
    // Its words follow the text's.
    await act(async () => {
      page.text.firstElementChild!.textContent = 'Leads to Greedy grab on c3';
    });
    expect(whole()).toBe('Leads to Greedy grab on c3');
    page.point('other', 'mouse');
    expect(whole()).toBeUndefined();
    page.end();
  });

  it('covers the popover or dialog the text is in, coming after it at its z-index', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse');
    expect(box()!.style.zIndex).toBe(`${FLOATING_Z_INDEX - 1}`);
    // Two popovers, then a dialog, whose z-index is on a box inside its portal.
    const layers = [`${FLOATING_Z_INDEX}`, `${FLOATING_Z_INDEX}`, '9999'].map((zIndex, i) => {
      const portal = document.body.appendChild(document.createElement('div'));
      const layer = i === 2 ? portal.appendChild(document.createElement('div')) : portal;
      layer.style.zIndex = zIndex;
      const part = layer.appendChild(document.createElement('div'));
      part.style.zIndex = '0';
      const text = part.appendChild(document.createElement('span'));
      text.style.textOverflow = 'ellipsis';
      text.textContent = `Cut text ${i}`;
      Object.defineProperty(text, 'scrollWidth', { value: 180 });
      // It opens under the mouse, with no other text between.
      pointer(text, 'pointerover', 'mouse');
      expect(whole()).toBe(`Cut text ${i}`);
      expect(box()!.style.zIndex).toBe(zIndex);
      expect(portal.nextElementSibling).toBe(box());
      return portal;
    });
    for (const layer of layers) layer.remove();
    page.end();
  });

  it('frees the copy from the width of the cut text, and breaks a word too long for its box', () => {
    const page = render();
    page.text.style.width = '96px';
    page.lay({ scroll: 180, client: 96 });
    page.point('words', 'mouse');
    expect(whole()).toBe(WORDS);
    const copy = box()!.querySelector<HTMLElement>('[style*="text-overflow"]')!;
    expect(copy.style.width).toBe('auto');
    expect(copy.style.overflowWrap).toBe('break-word');
    page.end();
  });

  it('shows nothing more of text that fits', () => {
    const page = render();
    page.lay({ scroll: 120, client: 120 });
    page.point('words', 'mouse');
    expect(whole()).toBeUndefined();
    page.end();
  });

  it('waits for the mouse to rest on cut text', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse', { ms: 100 });
    expect(whole()).toBeUndefined();
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(whole()).toBe(WORDS);
    page.end();
  });

  it('keeps waiting while the mouse moves from one part of cut text to another', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse', { ms: 100 });
    // Onto the text's own element, not the words inside it: another part of the same cut text.
    pointer(page.text, 'pointerover', 'mouse');
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(whole()).toBe(WORDS);
    page.end();
  });

  it('shows nothing once the mouse moves off the text before it rests there', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse', { ms: 100 });
    page.point('other', 'mouse', { ms: 400 });
    expect(whole()).toBeUndefined();
    page.end();
  });

  it('shows cut text again when the mouse moves off and back on before a render', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse');
    // One act around both, so React renders after the second, not between them.
    act(() => {
      page.over('other');
      page.over('words');
    });
    act(() => {
      jest.advanceTimersByTime(250);
    });
    expect(whole()).toBe(WORDS);
    page.end();
  });

  it('shows nothing more of a line a pixel taller than its box, which fits', () => {
    const page = render();
    page.lay({ scroll: 120, client: 120 }, { scroll: 17, client: 16 });
    page.point('words', 'mouse');
    expect(whole()).toBeUndefined();
    page.end();
  });

  it('shows nothing more under a drag, which passes over the text', () => {
    const page = render();
    page.lay({ scroll: 180, client: 120 });
    page.point('words', 'mouse', { buttons: 1 });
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
