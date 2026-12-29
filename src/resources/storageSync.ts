import type { Controller, Manager, Middleware } from '@data-client/react';

import { subscribeStorage } from '@/context/storage';

/**
 * Takes in what another tab saves under `key` (`subscribeStorage`), so each
 * tab shows what all of them saved: `load` puts what is saved now, under the
 * key it is given, into the store, told whether the other tab `removed` it.
 * Native has one window.
 */
export class StorageSync implements Manager {
  private controller?: Controller;
  private unsubscribe?: () => void;

  constructor(
    private readonly key: string,
    private readonly load: (controller: Controller, changed: string, removed: boolean) => void,
  ) {}

  middleware: Middleware = (controller) => {
    this.controller = controller;
    return (next) => next;
  };

  // What is saved now, not the event's value: this tab may have saved
  // something newer since the other tab's save queued the event. That it was
  // taken away in between is only in the event.
  private loadSaved = (changed: string, removed: boolean) => {
    if (this.controller) this.load(this.controller, changed, removed);
  };

  init() {
    this.unsubscribe = subscribeStorage(this.key, this.loadSaved);
  }

  cleanup() {
    this.unsubscribe?.();
  }
}
