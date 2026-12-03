import { readAsset } from '@/files/readAsset';

import { HiddenHost, type StartEngine } from './HiddenHost';
import type { UciEngine } from './uciEngine';

/** An engine that ships with the app, and its `loader` and `wasm` assets. */
export interface BundledHostProps {
  readonly engine: UciEngine;
  readonly loader: number;
  readonly wasm: number;
}

/**
 * Runs an engine that ships with the app, from its `loader` and `wasm`
 * assets, for as long as it's mounted, connected to `engine`: in a hidden web
 * view (`HiddenHost`), or on the web in a Web Worker (BundledHost.web.tsx).
 */
export function BundledHost({ engine, loader, wasm }: BundledHostProps) {
  return <HiddenHost engine={engine} start={startBundled(loader, wasm)} />;
}

/**
 * Starts an engine that ships with the app, from its `loader` and `wasm`
 * assets. They're read each time rather than kept, so choosing an opponent
 * that doesn't need the engine frees them too.
 */
const startBundled =
  (loader: number, wasm: number): StartEngine =>
  async (view, signal) => {
    const [source, binary] = await Promise.all([
      readAsset(loader).then((file) => file.text()),
      readAsset(wasm).then((file) => file.base64()),
    ]);
    if (!signal.aborted) view.start(source, binary);
  };
