/** The walk to the set-up of the opportunity row the learner points at, timed. */
import { useEffect, useMemo, useState } from 'react';

import type { PositionKey } from './lesson';
import { nextStop, shownStop, startWalk, type Walk, WALK_MS, walkId } from './routeWalk';
import type { RoutePreview, SetupPreview } from './view';

/**
 * Walks the board from `key` to `setup` (`routeWalk.ts`) while the learner
 * points at it, and what to show meanwhile: nothing while the board still
 * rests on the game, a stop on the way, then the set-up itself. `straight`,
 * for reduced motion, goes straight there.
 */
export function useRouteWalk(
  key: PositionKey,
  setup: SetupPreview | undefined,
  straight: boolean,
): { readonly walk?: Walk; readonly shown?: RoutePreview | SetupPreview } {
  const [last, setWalk] = useState<Walk>();
  const walk =
    last?.id === (setup && walkId(key, setup, straight))
      ? last
      : setup && startWalk(key, setup, { before: last, straight });
  if (walk !== last) setWalk(walk);
  useEffect(() => {
    if (!walk || walk.settled) return;
    const timer = setTimeout(
      () => setWalk(nextStop(walk)),
      walk.resting ? WALK_MS.dwell : WALK_MS.beat,
    );
    return () => clearTimeout(timer);
  }, [walk]);
  // Kept by hand, since the guidance built from it is.
  const stop = useMemo(() => walk && shownStop(walk), [walk]);
  return { walk, shown: walk?.settled ? setup : stop };
}
