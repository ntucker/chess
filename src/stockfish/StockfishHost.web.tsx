import { loadBundled, useWorkerHost } from '@/engine/workerHost.web';

import { liteStockfish } from './engine';
import { LOADER, WASM } from './files';

/**
 * Runs Stockfish lite in a Web Worker for as long as it's mounted and
 * connects it to `liteStockfish`, starting a new worker when one crashes,
 * stops answering or can't start. Unmounting it stops the worker.
 */
export function StockfishHost() {
  useWorkerHost(liteStockfish, (signal) => loadBundled(LOADER, WASM, signal));
  return null;
}
