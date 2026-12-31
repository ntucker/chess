/**
 * How the board walks to an opportunity's set-up as the learner points at its
 * row: the moves from the board's position to it (`SetupPreview.route`), one
 * after another, then the set-up itself. A long route walks its first move,
 * skips to just before its last two and walks those, so any walk ends within
 * a second and a half. Pure; `useRouteWalk.ts` times it.
 */
import { readPositionKey } from '@/game/replay';

import type { PositionKey } from './lesson';
import { startsWith } from './openings';
import { lineKeys } from './select';
import type { RoutePreview, SetupPreview } from './view';

/** A row is pointed at for `dwell` before its walk moves, so sweeping down the list leaves the board still; each stop then shows for `beat` (milliseconds). */
export const WALK_MS = { dwell: 120, beat: 300 } as const;

/** Routes of this many moves or fewer walk, and a row's caption names, every move. */
export const WHOLE_ROUTE = 4;

/** Where a walk is, as the pointed row's caption follows it. */
export interface Walked {
  /** How many of the route's moves the board shows. */
  readonly shown: number;
  /** The walk is over: the board shows the set-up and its trap. */
  readonly settled: boolean;
}

export interface Walk extends Walked {
  /** Which walk it is (`walkId`): another starts anew. */
  readonly id: string;
  /** Each stop's board, nearest first; none where nothing walks (`routeStops`): the board cuts to the set-up at once. */
  readonly stops: readonly RoutePreview[];
  /** Its board has not moved since the row was pointed at. */
  readonly resting: boolean;
}

/** How many of a route's `length` moves each stop of its walk shows. */
const stopsOf = (length: number): readonly number[] =>
  length <= WHOLE_ROUTE
    ? Array.from({ length }, (_, n) => n + 1)
    : [1, length - 2, length - 1, length];

/**
 * The boards a walk from `key` to `setup` stops at. None where its route
 * doesn't lead there from `key`: a set-up found from another position, or a
 * row worked out for the board before this one.
 */
export function routeStops(
  key: PositionKey,
  { route, at }: Pick<SetupPreview, 'route' | 'at'>,
): RoutePreview[] {
  if (!route) return [];
  const keys = lineKeys(route, readPositionKey(key));
  if (keys.length !== route.length + 1 || keys.at(-1) !== at) return [];
  return stopsOf(route.length).map((shown, n, all) => ({
    kind: 'route',
    at: keys[shown],
    route: route.slice(0, shown),
    ...(shown - (all[n - 1] ?? 0) === 1 && { move: route[shown - 1] }),
  }));
}

/** Which walk pointing at `setup` from `key` is: a finder's row sharpening in place keeps its own going. */
export const walkId = (key: PositionKey, { at, route }: Pick<SetupPreview, 'route' | 'at'>) =>
  `${key} ${at} ${route?.join()}`;

/**
 * The walk to `setup` from `key`, from as far along as the walk `before` it
 * already shows, so a set-up further down another's line goes on from there.
 * `straight`, for reduced motion, goes to the set-up at once.
 */
export function startWalk(
  key: PositionKey,
  setup: Pick<SetupPreview, 'route' | 'at'>,
  { before, straight }: { readonly before?: Walk; readonly straight?: boolean } = {},
): Walk {
  const stops = straight ? [] : routeStops(key, setup);
  const on = before && shownStop(before)?.route;
  const reached = on && stops.findLast(({ route }) => startsWith(on, route));
  return {
    id: walkId(key, setup),
    stops,
    shown: reached?.route.length ?? 0,
    resting: true,
    settled: !stops.length,
  };
}

/** `walk` at its next stop, or once past its last, at the set-up. */
export function nextStop(walk: Walk): Walk {
  const next = walk.stops.find(({ route }) => route.length > walk.shown);
  return { ...walk, resting: false, ...(next ? { shown: next.route.length } : { settled: true }) };
}

/** The stop `walk`'s board shows, if it has left the game's. A walk that starts partway cuts there. */
export function shownStop({ stops, shown, resting }: Walk): RoutePreview | undefined {
  const stop = stops.find(({ route }) => route.length === shown);
  return stop && resting ? { ...stop, move: undefined } : stop;
}
