import { describe, expect, it } from '@jest/globals';

import { watchPick } from './pointer';

describe('watchPick', () => {
  it('reads the pick before a handler inside the board acts on the press', () => {
    const board = document.createElement('div');
    const squares = board.appendChild(document.createElement('div'));
    let selected: string | undefined = 'e2';
    squares.addEventListener('pointerdown', () => {
      selected = undefined;
    });
    const pick = watchPick(
      board,
      () => selected,
      () => {},
    );
    squares.dispatchEvent(
      Object.assign(new Event('pointerdown', { bubbles: true }), { isPrimary: true, buttons: 1 }),
    );
    expect(selected).toBeUndefined();
    expect(pick.beforePress()).toBe('e2');
  });
});
