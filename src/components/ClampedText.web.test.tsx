import { describe, expect, it } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { themes } from '@/theme/theme';

import { ClampedText } from './ClampedText';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORDS = 'Leads to Greedy grab on h6';

/** The text's element, `cut` or not, as the browser would lay it out. */
function render() {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <ClampedText role="caption">{WORDS}</ClampedText>
      </SilkProvider>,
    ),
  );
  const text = host.firstElementChild as HTMLElement;
  return {
    text,
    lay(width: { scroll: number; client: number }) {
      Object.defineProperty(text, 'scrollWidth', { value: width.scroll, configurable: true });
      Object.defineProperty(text, 'clientWidth', { value: width.client, configurable: true });
    },
    point(type: string, pointerType: string) {
      // jsdom has no PointerEvent: a mouse event that carries the pointer's type.
      const event = new MouseEvent(type, {
        bubbles: true,
        relatedTarget: type === 'pointerout' ? document.body : null,
      });
      act(() => {
        text.dispatchEvent(Object.assign(event, { pointerType }));
      });
    },
    end() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** The whole text laid over the page, if it shows. */
const whole = () => [...document.body.children].find((node) => node.getAttribute('aria-hidden'));

describe('ClampedText', () => {
  it('shows its whole text over the page while a mouse rests on it, only where it was cut', () => {
    const shown = render();
    shown.lay({ scroll: 180, client: 120 });
    shown.point('pointerover', 'mouse');
    expect(whole()?.textContent).toBe(WORDS);
    shown.point('pointerout', 'mouse');
    expect(whole()).toBeUndefined();
    // Text that fits has nothing more to show.
    shown.lay({ scroll: 120, client: 120 });
    shown.point('pointerover', 'mouse');
    expect(whole()).toBeUndefined();
    shown.end();
  });

  it('shows nothing more for a touch, which has no resting mouse', () => {
    const touched = render();
    touched.lay({ scroll: 180, client: 120 });
    touched.point('pointerover', 'touch');
    expect(whole()).toBeUndefined();
    touched.end();
  });

  it('hides its whole text when the page scrolls under it', () => {
    const scrolled = render();
    scrolled.lay({ scroll: 180, client: 120 });
    scrolled.point('pointerover', 'mouse');
    act(() => {
      document.dispatchEvent(new Event('scroll'));
    });
    expect(whole()).toBeUndefined();
    scrolled.end();
  });
});
