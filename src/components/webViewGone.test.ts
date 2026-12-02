import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { AppState, type AppStateStatus } from 'react-native';

import { replaceGoneWebView } from './webViewGone';

const listeners = new Set<(state: AppStateStatus) => void>();

/** Puts the app in `state`, and tells the listeners `replaceGoneWebView` added. */
function setAppState(state: AppStateStatus) {
  Object.defineProperty(AppState, 'currentState', { value: state, configurable: true });
  for (const listener of [...listeners]) listener(state);
}

afterEach(() => {
  listeners.clear();
  jest.restoreAllMocks();
});

describe('replaceGoneWebView', () => {
  it('replaces the web view at once in the foreground', () => {
    setAppState('active');
    const replace = jest.fn();
    replaceGoneWebView(replace);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('replaces the web view at once while the state is not known yet', () => {
    setAppState(null as unknown as AppStateStatus);
    const replace = jest.fn();
    replaceGoneWebView(replace);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('waits in the background until the app comes back, then replaces it once', () => {
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    });
    setAppState('background');
    const replace = jest.fn();
    replaceGoneWebView(replace);
    setAppState('inactive');
    expect(replace).not.toHaveBeenCalled();
    setAppState('active');
    setAppState('background');
    setAppState('active');
    expect(replace).toHaveBeenCalledTimes(1);
  });
});
