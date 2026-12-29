// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { InFront } from '@/context/inFront';
import { themes } from '@/theme/theme';

import { InnerScroll } from './InnerScroll';
import { Sheet } from './Sheet';

// Its font needs Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Renders the sheet open, with reduced motion: React Native Web's Modal
 * takes Escape once its entrance animation ends, which jsdom never runs.
 */
let cleanup = () => {};
afterEach(() => cleanup());

function renderSheet(onClose: () => void, children: ReactNode = null) {
  const matchMedia = window.matchMedia;
  window.matchMedia = (media: string) => ({
    ...matchMedia(media),
    matches: media.includes('prefers-reduced-motion: reduce'),
  });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <Sheet open title="Settings" onClose={onClose}>
          {children}
        </Sheet>
      </SilkProvider>,
    ),
  );
  cleanup = () => {
    act(() => root.unmount());
    host.remove();
    window.matchMedia = matchMedia;
    cleanup = () => {};
  };
}

describe('Sheet', () => {
  it('closes on Escape', () => {
    const onClose = jest.fn();
    renderSheet(onClose);
    act(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keyup', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a press beside it, not on one inside it', () => {
    const onClose = jest.fn();
    renderSheet(onClose);
    const title = document.getElementById(
      document.querySelector('[aria-modal="true"]')!.getAttribute('aria-labelledby')!,
    )!;
    // Silk's Dialog catches presses on the veil in a layer just before its
    // panel (which its gesture detector may wrap).
    let panel = document.querySelector('[data-testid="sheet"]')!;
    while (!panel.previousElementSibling) panel = panel.parentElement!;
    const veil = panel.previousElementSibling;
    const tap = (on: Element) =>
      act(() => {
        on.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        on.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      });
    tap(title);
    expect(onClose).not.toHaveBeenCalled();
    tap(veil);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('scrolls a list it holds with the rest, rather than leave it short', () => {
    renderSheet(
      () => {},
      <InnerScroll accessibilityLabel="People" maxHeight={120}>
        {null}
      </InnerScroll>,
    );
    const list = getComputedStyle(document.querySelector('[aria-label="People"]')!);
    expect(list.maxHeight).toBe('');
    expect(list.overflowY).not.toBe('auto');
  });

  /** Renders the sheet into a detached root; `render` again on a screen in front or not. */
  function renderFocusable(open: boolean, onClose: () => void) {
    const root = createRoot(document.createElement('div'));
    const render = (inFront = true) =>
      act(() =>
        root.render(
          <SilkProvider theme={themes.dark}>
            <InFront value={inFront}>
              <Sheet open={open} title="Settings" onClose={onClose}>
                {null}
              </Sheet>
            </InFront>
          </SilkProvider>,
        ),
      );
    return { render, unmount: () => act(() => root.unmount()) };
  }

  it('closes once another screen comes on top of its own', () => {
    const onClose = jest.fn();
    const sheet = renderFocusable(true, onClose);
    sheet.render();
    expect(onClose).not.toHaveBeenCalled();
    sheet.render(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    sheet.unmount();
  });

  it('closed, shows nothing and leaves its screen going behind another alone', () => {
    const onClose = jest.fn();
    const sheet = renderFocusable(false, onClose);
    sheet.render();
    expect(document.querySelector('[aria-modal="true"]')).toBeNull();
    sheet.render(false);
    expect(onClose).not.toHaveBeenCalled();
    sheet.unmount();
  });
});
