// What counts as pointing at something: which pointers hover, and which focus
// comes from the keyboard.

import type { FocusEvent as ReactFocusEvent } from 'react';

/**
 * Whether a pointer of `pointerType` hovers: a mouse does; a finger or pen
 * only presses. The panels beside the board go by this rule; a control
 * goes by `hoversControl`, which counts a pen.
 */
export const hovers = (pointerType: string) => pointerType === 'mouse';

/**
 * Whether a pointer of `pointerType` hovers a control: anything but a finger,
 * whose pointer leaves as it lifts. React Native Web's Pressable goes by this
 * rule, so a popup that a Pressable opens on hover goes by it too: a pen that
 * opens it by hovering the Pressable then holds it open by hovering the popup.
 */
export const hoversControl = (pointerType: string) => pointerType !== 'touch';

/** Whether the page's main pointer is a mouse: a device with one likely has a real keyboard, so focusing a box brings up none on screen. */
export const hasMouse = () =>
  process.env.EXPO_OS === 'web' && window.matchMedia('(hover: hover)').matches;

/**
 * Whether a focus event came from the keyboard, so pointing at what it
 * focuses: on the web, a tap or click focuses a button too, and a finger
 * lifting after a hold would point at it again. Natively only a keyboard or
 * D-pad focuses one. `event` is a React Native focus event, which on the web
 * is the DOM's.
 */
export const keyboardFocused = (event: unknown) =>
  process.env.EXPO_OS !== 'web' || (event as ReactFocusEvent).target.matches(':focus-visible');
