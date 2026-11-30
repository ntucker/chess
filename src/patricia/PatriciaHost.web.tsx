import { loadBundled, useWorkerHost } from '@/stockfish/StockfishHost.web';

import { patricia } from './engine';
import { LOADER, WASM } from './files';

/**
 * Runs Patricia in a Web Worker for as long as it's mounted and connects it
 * to `patricia`, as StockfishHost runs Stockfish lite.
 */
export function PatriciaHost() {
  useWorkerHost(patricia, (signal) => loadBundled(LOADER, WASM, signal));
  return null;
}
