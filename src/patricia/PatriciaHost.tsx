import { HiddenHost, startBundled } from '@/stockfish/StockfishHost';

import { patricia } from './engine';
import { LOADER, WASM } from './files';

const startPatricia = startBundled(LOADER, WASM);

/**
 * Runs Patricia for as long as it's mounted, in a hidden web view, and
 * connects it to `patricia`, as StockfishHost runs Stockfish lite.
 */
export function PatriciaHost() {
  return <HiddenHost engine={patricia} start={startPatricia} />;
}
