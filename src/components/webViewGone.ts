import { AppState } from 'react-native';

/**
 * Handles Android ending the process behind a DOM component's web view (to
 * free memory, or it crashed), from its `dom.onRenderProcessGone`: `replace`
 * gives the component a new web view. It runs at once unless the app is in
 * the background, and there once the app comes back, as Expo's own handler
 * does: a new web view there would take back the memory Android just freed.
 *
 * Expo's handler reloads the page in the same web view instead. Android says
 * not to reuse that web view, and on the emulator the reloaded page often
 * couldn't reach the app: it threw before the component mounted.
 */
export function replaceGoneWebView(replace: () => void) {
  // Not `=== 'active'`: a state not known yet mustn't wait forever.
  if (AppState.currentState !== 'background') {
    replace();
    return;
  }
  const subscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    subscription.remove();
    replace();
  });
}
