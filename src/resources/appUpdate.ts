import { type Controller, type Manager, type Middleware, useCache } from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { AppState, type NativeEventSubscription } from 'react-native';

import { downloadUpdate, UPDATES_ITSELF } from '@/files/appUpdate';

/** Brings the app up to date, looking again after 10 minutes, or sooner if it failed; true when that takes installing an APK. */
export const updateApp = new Endpoint(downloadUpdate, {
  name: 'updateApp',
  dataExpiryLength: 10 * 60_000,
});

/** Whether the newest build runs only once the learner installs its APK. */
export const useNeedsInstall = () => useCache(updateApp) === true;

/** Keeps the Android app up to date: looks for a newer build when it starts and each time it comes back. */
export class AppUpdates implements Manager {
  private controller?: Controller;
  private subscription?: NativeEventSubscription;

  middleware: Middleware = (controller) => {
    this.controller = controller;
    return (next) => next;
  };

  init() {
    if (!UPDATES_ITSELF) return;
    this.look();
    this.subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') this.look();
    });
  }

  cleanup() {
    this.subscription?.remove();
  }

  private look() {
    // A failed look (offline, say) is only tried again at the next one.
    void this.controller?.fetchIfStale(updateApp);
  }
}
