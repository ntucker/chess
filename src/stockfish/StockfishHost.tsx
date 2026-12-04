import { BundledHost } from '@/engine/BundledHost';

import { liteStockfish } from './engine';
import { LOADER, WASM } from './files';

/**
 * Runs Stockfish lite for as long as it's mounted and connects it to
 * `liteStockfish`. An engine that crashes, stops answering or can't start is
 * replaced. Unmounting it frees the engine.
 */
export function StockfishHost() {
  return <BundledHost engine={liteStockfish} loader={LOADER} wasm={WASM} />;
}
