// For tests only: a pointer and a press on a row React Native Web renders in jsdom.
import { act } from 'react';

/** A pointer of `pointerType` coming onto or moving on `row`, with `buttons` held, or leaving it for the page. */
export const pointer = (
  row: Element,
  type: 'pointerover' | 'pointermove' | 'pointerout',
  pointerType: string,
  buttons = 0,
) =>
  act(() => {
    // jsdom has no PointerEvent: a mouse event that carries the pointer's type.
    const event = new MouseEvent(type, {
      bubbles: true,
      buttons,
      relatedTarget: type === 'pointerout' ? document.body : null,
    });
    row.dispatchEvent(Object.assign(event, { pointerType }));
  });

/** A press going down on `row`, or lifting from it. */
export const press = (row: HTMLElement, type: 'mousedown' | 'mouseup') =>
  act(() => {
    row.dispatchEvent(
      new MouseEvent(type, { bubbles: true, button: 0, buttons: type === 'mousedown' ? 1 : 0 }),
    );
  });
