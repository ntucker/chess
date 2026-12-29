/* eslint-disable @typescript-eslint/no-require-imports -- Metro bundles an asset for each static require. */
/** What runs every network (`startNetwork`). */
export const NETWORK_WASM: number = require('@/assets/maia/network.wasm');
/** The text of maia.worker.ts as one script, for Android's web view (`yarn maia-workers`). */
export const WORKER: number = require('@/assets/maia/maia.worker.js.txt');
/* eslint-enable @typescript-eslint/no-require-imports */
