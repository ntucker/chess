import { describe, expect, it, jest } from '@jest/globals';
import type { MouseEvent } from 'react';
import type { GestureResponderEvent } from 'react-native';

import { onPlainPress } from './navigation';

/** A web click on a link, with its button and modifier keys. */
const click = (keys: Partial<MouseEvent<HTMLAnchorElement>> = {}) =>
  ({
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault: jest.fn(),
    ...keys,
  }) as unknown as MouseEvent<HTMLAnchorElement>;

describe('onPlainPress', () => {
  it("goes its own way on a left click, in place of the link's", () => {
    const go = jest.fn();
    const event = click();
    onPlainPress(go)(event);
    expect(go).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('leaves a middle click or a modified click to the browser', () => {
    const go = jest.fn();
    for (const event of [
      click({ button: 1 }),
      click({ metaKey: true }),
      click({ ctrlKey: true }),
      click({ shiftKey: true }),
      click({ altKey: true }),
    ]) {
      onPlainPress(go)(event);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    expect(go).not.toHaveBeenCalled();
  });

  it('goes its own way on a tap, which has no button', () => {
    const go = jest.fn();
    const tap = { preventDefault: jest.fn() } as unknown as GestureResponderEvent;
    onPlainPress(go)(tap);
    expect(go).toHaveBeenCalledTimes(1);
  });
});
