// Patricia's files, built for WebAssembly by `yarn patricia`
// (scripts/build-patricia.mjs). They ship as assets beside the app's code,
// not inside it.
/* eslint-disable @typescript-eslint/no-require-imports -- Metro bundles an asset for each static require. */

/** The engine's JavaScript loader, kept as text so Metro doesn't bundle it. */
export const LOADER: number = require('@/assets/patricia/patricia.js.txt');

/** The engine itself, with its three networks. */
export const WASM: number = require('@/assets/patricia/patricia.wasm');
