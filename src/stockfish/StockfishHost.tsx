import { HiddenHost, startBundled } from '@/engine/HiddenHost';

import { liteStockfish } from './engine';
import { LOADER, WASM } from './files';

const startLite = startBundled(LOADER, WASM);

/**
 * Runs Stockfish lite for as long as it's mounted, in a hidden web view
 * (EngineView), and connects it to `liteStockfish`. An engine that
 * crashes, stops answering or can't start gets a new web view. Unmounting it
 * frees the engine and its web view.
 */
export function StockfishHost() {
  return <HiddenHost engine={liteStockfish} start={startLite} />;
}
