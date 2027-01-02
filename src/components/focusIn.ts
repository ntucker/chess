/**
 * Focuses the first element inside `container` (a view's ref) that `selector`
 * finds, on the web; elsewhere nothing moves focus into a view.
 */
export function focusIn(container: unknown, selector: string) {
  if (process.env.EXPO_OS !== 'web') return;
  (container as HTMLElement | null)?.querySelector<HTMLElement>(selector)?.focus();
}

/** Finds the chosen one of a group of radios, as React Native Web draws `checked`. */
export const CHOSEN_RADIO = '[aria-checked="true"]';

/** Finds the first link or button, where there are no radios. */
export const FIRST_CONTROL = 'a, button, [role="button"]';
