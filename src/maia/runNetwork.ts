import { useSyncExternalStore } from 'react';

import { encodeBase64 } from '@/files/base64';

import { loadOnce } from './loadOnce';
import type { PositionReading } from './maia';
import type { NetworkSource } from './models';
import type { NetworkViewRef, SentReading } from './NetworkView';

/** A position asked about and not answered yet. */
interface Request {
  readonly network: NetworkSource;
  readonly line: readonly string[];
  resolve(reading: PositionReading): void;
  reject(error: Error): void;
}
const waiting = new Map<number, Request>();
let nextId = 0;

/** Asks the web view that runs now about a request; none runs while `NetworkHost` starts one. */
let send: ((id: number, request: Request) => void) | undefined;

let needed = false;
const listeners = new Set<() => void>();

/** Whether anything has asked for a network, for `NetworkHost` to run them from then on. */
export const useNetworksNeeded = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => needed,
    () => false,
  );

/**
 * What `network` makes of the position after `line` (UCI moves from the
 * starting position), worked out in `NetworkHost`'s web view, off every thread
 * the app draws with. The web needs no host (runNetwork.web.ts).
 */
export const runNetwork = (
  network: NetworkSource,
  line: readonly string[],
): Promise<PositionReading> =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    const request = { network, line, resolve, reject };
    waiting.set(id, request);
    send?.(id, request);
    if (needed) return;
    needed = true;
    for (const listener of listeners) listener();
  });

/** Takes a request that has its answer off the list, if another web view's answer hasn't. */
function settle(id: number): Request | undefined {
  const request = waiting.get(id);
  waiting.delete(id);
  return request;
}

/** How `NetworkHost` tells what its web view does. */
export const networkEvents = {
  /** `view` is ready: it's asked everything that waits, and what comes. */
  started(view: NetworkViewRef) {
    const load = loadOnce(
      async ({ id, read }: NetworkSource) => view.load(id, encodeBase64(await read())),
      ({ id }) => id,
    );
    const ask = (id: number, { network, line }: Request) =>
      load(network).then(
        () => {
          // The next web view asks for itself.
          if (send === ask) view.read(id, network.id, line);
        },
        (error: Error) => settle(id)?.reject(error),
      );
    send = ask;
    waiting.forEach((request, id) => ask(id, request));
  },
  read(id: number, { fingerprint, ...reading }: SentReading) {
    settle(id)?.resolve({ ...reading, fingerprint: Float32Array.from(fingerprint) });
  },
  unread(id: number, message: string) {
    settle(id)?.reject(new Error(message));
  },
  /** The web view went: what it was asked waits for the next one. */
  gone() {
    send = undefined;
  },
  /** What runs the networks failed, which another web view may too: nothing waits on. */
  failed(message: string) {
    send = undefined;
    for (const id of [...waiting.keys()]) settle(id)?.reject(new Error(message));
  },
};
