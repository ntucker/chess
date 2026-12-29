import { useSyncExternalStore } from 'react';

import type { PositionReading } from './maia';
import type { MaiaRequest, MaiaResponse } from './maia.worker';
import type { NetworkSource } from './models';
import { type NetworkRunner, networkRunner } from './networkRunner';

/** The runner of the web view that runs now; none does while `NetworkHost` starts one. */
let runner: NetworkRunner | undefined;
/** Who waits for the next. */
const waiting: { resolve(runner: NetworkRunner): void; reject(error: Error): void }[] = [];

const nextRunner = () =>
  new Promise<NetworkRunner>((resolve, reject) => {
    if (runner) resolve(runner);
    else waiting.push({ resolve, reject });
  });

/** Why a web view's requests fail when it goes, for `runNetwork` to ask the next one. */
const GONE = new Error('The web view went');

let needed = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether anything has asked for a network, for `NetworkHost` to run them from then on. */
export const useNetworksNeeded = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => needed,
    () => false,
  );

/**
 * What `network` makes of the position after `line` (UCI moves from the
 * starting position), worked out in `NetworkHost`'s web view, off every thread
 * the app draws with. The web needs no host (runNetwork.web.ts).
 */
export async function runNetwork(
  network: NetworkSource,
  line: readonly string[],
): Promise<PositionReading> {
  if (!needed) {
    needed = true;
    for (const listener of listeners) listener();
  }
  for (;;) {
    const asked = await nextRunner();
    try {
      return await asked.read(network, line);
    } catch (error) {
      if (error !== GONE) throw error;
    }
  }
}

/** How `NetworkHost` tells what its web view does. */
export const networkEvents = {
  /** A web view's page is ready for requests through `post`; it may be the same one's, loaded again. */
  started(post: (request: MaiaRequest) => void) {
    runner?.stop(GONE);
    const started = (runner = networkRunner(post));
    for (const { resolve } of waiting.splice(0)) resolve(started);
  },
  answered(response: MaiaResponse) {
    runner?.answered(response);
  },
  /** The web view went: what it was asked waits for the next one. */
  gone() {
    runner?.stop(GONE);
    runner = undefined;
  },
  /** The worker failed, as it may in the next web view too: every request fails. */
  failed(message: string) {
    const error = new Error(message);
    runner?.stop(error);
    runner = undefined;
    for (const { reject } of waiting.splice(0)) reject(error);
  },
};
