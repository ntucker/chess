// For tests only: helpers for the endpoint tests in this folder. Metro bundles
// only what the app imports, so this never ships.
import { Controller, type Manager, NetworkManager } from '@data-client/react';
import { initialState, prepareStore } from '@data-client/react/redux';

/** A fresh Data Client store's controller, as the app's DataProvider gives, with the app's `managers` under test. */
export const newController = (...managers: Manager[]) =>
  prepareStore(initialState, () => [...managers, new NetworkManager()], Controller).controller;

/**
 * Waits until a scripted Stockfish, whose commands are recorded in `sent`,
 * starts searching after `moves` (space-separated UCI), the `times`th time.
 * The store calls the endpoint asynchronously, so the search starts a few
 * ticks after the fetch.
 */
export async function waitForSearch(sent: readonly string[], moves: string, times = 1) {
  const position = `position startpos moves ${moves}`;
  for (let tick = 0; sent.filter((command) => command === position).length < times; tick++) {
    if (tick > 100) throw new Error(`Stockfish never searched ${moves}`);
    await new Promise((resolve) => setTimeout(resolve));
  }
}

/**
 * lichess as the app asks it, standing in for the fetch the test page lacks:
 * `install()`, before each test, clears `localStorage` and the script; then
 * each call is recorded in `calls` and answered by the next of `answers`.
 */
export function scriptedFetch() {
  const script = {
    calls: [] as { url: string; init?: RequestInit }[],
    answers: [] as (() => Promise<Response>)[],
    install() {
      localStorage.clear();
      script.calls = [];
      script.answers = [];
      globalThis.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
        script.calls.push({ url: String(url), init });
        return script.answers.shift()!();
      };
    },
  };
  return script;
}

/** An answer for `scriptedFetch` with `body` as its JSON. */
export const json = (body: object) => async () =>
  ({ ok: true, status: 200, json: async () => body }) as Response;
