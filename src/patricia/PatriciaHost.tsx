import { BundledHost } from '@/engine/BundledHost';

import { patricia } from './engine';
import { LOADER, WASM } from './files';

/** Runs Patricia for as long as it's mounted and connects it to `patricia`. */
export function PatriciaHost() {
  return <BundledHost engine={patricia} loader={LOADER} wasm={WASM} />;
}
