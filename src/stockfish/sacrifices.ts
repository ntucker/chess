import type { Watcher } from '@/evaluation/evaluation';
import { sacrificesAfter } from '@/review/exchange';

/**
 * How deep a search of the sacrifices alone goes before the set-up finder
 * reads it: the first whole depth of at least this. It only names the best
 * two, each judged by a sketch after it, so it is shallower than a sketch
 * (`SKETCH_DEPTH`): at 100 positions of real games it took 31 ms in Node
 * against a sketch's 225, and named the two found to set a trap, one of
 * which depth 4 missed.
 */
export const SACRIFICES_DEPTH = 10;

/**
 * Has `watch` search only the moves it is given, the piece sacrifices in the
 * position after `line` (`sacrificesAfter`). Where there are none, `watcher`
 * is told so at once, a final analysis with no line: an engine given no move
 * to look at looks at them all. Returns a function that stops watching.
 */
export function watchSacrifices(
  line: readonly string[],
  watcher: Watcher,
  watch: (only: readonly string[]) => () => void,
): () => void {
  const only = sacrificesAfter(line);
  if (only.length) return watch(only);
  let watching = true;
  // Only once the caller has the function that stops it, as an engine answers.
  queueMicrotask(() => {
    if (watching) watcher.update({ lines: [], depth: 0, final: true });
  });
  return () => {
    watching = false;
  };
}
