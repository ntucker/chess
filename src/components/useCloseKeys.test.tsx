import { afterEach, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { BackHandler } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';

import { useCloseKeys } from './useCloseKeys';

let root: Root | undefined;
afterEach(() => {
  jest.restoreAllMocks();
  act(() => root?.unmount());
  root = undefined;
});

/**
 * Renders a panel that closes with `useCloseKeys`; returns what Android's back does, and a
 * rerender on a screen in front or not.
 */
function panel(onClose: () => void) {
  const handlers: Parameters<typeof BackHandler.addEventListener>[1][] = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
    handlers.push(handler);
    return { remove: () => handlers.splice(handlers.indexOf(handler), 1) };
  });
  function Panel() {
    useCloseKeys(onClose);
    return null;
  }
  const shown = (inFront = true) => (
    <InFront value={inFront}>
      <Panel />
    </InFront>
  );
  act(() => {
    root = createRoot();
    root.render(shown());
  });
  return {
    back: () => handlers.map((handler) => handler({} as never)),
    rerender: (inFront: boolean) => act(() => root!.render(shown(inFront))),
  };
}

it("closes on Android's back, which then stays on the screen", () => {
  const onClose = jest.fn();
  const { back } = panel(onClose);
  expect(back()).toEqual([true]);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('leaves back alone while another screen is in front', () => {
  const onClose = jest.fn();
  const { back, rerender } = panel(onClose);
  rerender(false);
  expect(back()).toEqual([]);
  expect(onClose).not.toHaveBeenCalled();
});
