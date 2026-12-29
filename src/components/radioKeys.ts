import type { KeyDownEvent } from 'react-native';

import { CHOSEN_RADIO } from './focusIn';

/**
 * On the web, has the arrow keys, Home and End choose among the radios inside
 * `group` (a view's ref), those that are disabled left out, and move the focus
 * with the choice. The key is then the group's: it doesn't step the board's
 * moves too (`useScreenKeys`). For the group's `onKeyDown`.
 */
export function chooseByKey(event: KeyDownEvent, group: unknown) {
  const radios = [
    ...(group as HTMLElement).querySelectorAll<HTMLElement>(
      '[role="radio"]:not([aria-disabled="true"])',
    ),
  ];
  // The tooltip of a disabled one takes the focus too: from there, on from the chosen one.
  const focused = radios.indexOf(document.activeElement as HTMLElement);
  const at = focused < 0 ? radios.findIndex((radio) => radio.matches(CHOSEN_RADIO)) : focused;
  const last = radios.length - 1;
  const before = at > 0 ? at - 1 : last;
  const after = at < last ? at + 1 : 0;
  const targets: Record<string, number> = {
    ArrowLeft: before,
    ArrowUp: before,
    ArrowRight: after,
    ArrowDown: after,
    Home: 0,
    End: last,
  };
  const { key } = event.nativeEvent;
  if (!Object.hasOwn(targets, key)) return;
  event.preventDefault();
  const radio = radios[targets[key]];
  radio.focus();
  radio.click();
}
