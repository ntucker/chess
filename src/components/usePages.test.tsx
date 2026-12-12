import { afterEach, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { BackHandler } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';

import { haptic } from './haptics';
import { usePages } from './usePages';

jest.mock('./haptics', () => ({ haptic: jest.fn() }));

let root: Root | undefined;
afterEach(() => {
  jest.restoreAllMocks();
  act(() => root?.unmount());
  root = undefined;
  jest.mocked(haptic).mockClear();
});

type Page = 'lesson' | 'scoresheet';

/** Renders pages from `usePages`; returns what shows, a way to pick, and what Android's back does. */
function pages(opened?: Page) {
  const handlers: Parameters<typeof BackHandler.addEventListener>[1][] = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
    handlers.push(handler);
    return { remove: () => handlers.splice(handlers.indexOf(handler), 1) };
  });
  let current: ReturnType<typeof usePages<Page>> | undefined;
  function Pages({
    shown,
    missing,
    entry,
  }: {
    readonly shown: boolean;
    readonly missing?: Page[];
    readonly entry?: Page;
  }) {
    current = usePages<Page>('lesson', shown, missing, entry);
    return null;
  }
  const render = (
    shown: boolean,
    { missing, entry, inFront = true }: { missing?: Page[]; entry?: Page; inFront?: boolean } = {},
  ) =>
    act(() =>
      root!.render(
        <InFront value={inFront}>
          <Pages shown={shown} missing={missing} entry={entry} />
        </InFront>,
      ),
    );
  root = createRoot();
  render(true, { entry: opened });
  return {
    page: () => current!.page,
    show: (page: Page) => act(() => current!.show(page)),
    render,
    back: () => {
      let handled: (boolean | null | undefined)[] = [];
      act(() => {
        handled = handlers.map((handler) => handler({} as never));
      });
      return handled;
    },
  };
}

it("returns home on Android's back, which then stays on the screen", () => {
  const { page, show, back } = pages();
  expect(back()).toEqual([]);
  show('scoresheet');
  expect(page()).toBe('scoresheet');
  expect(back()).toEqual([true]);
  expect(page()).toBe('lesson');
  expect(back()).toEqual([]);
});

it('ticks as a page is picked, but not on Back, which the system answers', () => {
  const { show, back } = pages();
  show('scoresheet');
  expect(haptic).toHaveBeenCalledTimes(1);
  expect(haptic).toHaveBeenCalledWith('pageSettled');
  back();
  expect(haptic).toHaveBeenCalledTimes(1);
});

it('leaves back to the screen pushed over it, as /openings is over a lesson', () => {
  const { page, show, render, back } = pages();
  show('scoresheet');
  render(true, { inFront: false });
  expect(back()).toEqual([]);
  expect(page()).toBe('scoresheet');
});

it('reads as home while the pages are not shown, leaving back to the screen', () => {
  const { page, show, render, back } = pages();
  show('scoresheet');
  render(false);
  expect(page()).toBe('lesson');
  expect(back()).toEqual([]);
  // The page picked comes back with the pages.
  render(true);
  expect(page()).toBe('scoresheet');
});

it('drops a page picked that the screen has nothing for, leaving back to the screen', () => {
  const { page, show, render, back } = pages();
  show('scoresheet');
  render(true, { missing: ['scoresheet'] });
  expect(page()).toBe('lesson');
  expect(back()).toEqual([]);
  // It doesn't come back on its own with the page.
  render(true);
  expect(page()).toBe('lesson');
});

it("leaves Back to the router while the screen's own entry is open, as an opened opportunity", () => {
  const { page, show, render, back } = pages();
  show('scoresheet');
  render(true, { entry: 'scoresheet' });
  expect(back()).toEqual([]);
  expect(page()).toBe('scoresheet');
  render(true);
  expect(back()).toEqual([true]);
  expect(page()).toBe('lesson');
});

it("returns to the page an entry of its own was opened from, as a cue's card opens a guide", () => {
  const { page, render } = pages();
  render(true, { entry: 'scoresheet' });
  expect(page()).toBe('scoresheet');
  render(true);
  expect(page()).toBe('lesson');
});

it('opens on the page an entry of its own shows on, as after a reload there', () => {
  const { page, back } = pages('scoresheet');
  expect(page()).toBe('scoresheet');
  expect(back()).toEqual([]);
});

it('shows the page of an entry of its own that comes back, as Forward to an opened guide', () => {
  const { page, show, render } = pages();
  show('scoresheet');
  render(true, { entry: 'scoresheet' });
  render(true);
  show('lesson');
  render(true, { entry: 'scoresheet' });
  expect(page()).toBe('scoresheet');
});
