import { useDLE } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';
import { useCallback, useMemo } from 'react';

import { readStorage, storageKey, writeStorage } from '@/context/storage';
import type { GameGuides } from '@/lesson/guides';
import type { PositionKey } from '@/lesson/lesson';
import {
  parseSavedSetups,
  playedGuides,
  savedKey,
  type SavedSetup,
  type SavedSetups,
  savedSetupsText,
  withMeasured,
  withoutSaved,
  withSaved,
} from '@/opportunity/saved';

import { useGuidesBeside, useSavedGuides } from './lesson';
import { StorageSync } from './storageSync';

/** Where the saved set-ups are kept (`savedSetupsText`), under the name the first saved finds took. */
const KEY = storageKey('finds');

/** The set-ups the device keeps (src/opportunity/saved.ts), by lesson id: one record for every lesson. */
export class DeviceSetups extends Entity {
  readonly lessons: SavedSetups = {};

  pk() {
    return 'device';
  }

  static key = 'DeviceSetups';
}

const saved = (): SavedSetups => parseSavedSetups(readStorage(KEY) ?? '');

/** Keeps `setups` as the device's saved set-ups, and answers with them. */
const save = (setups: SavedSetups) => {
  writeStorage(KEY, savedSetupsText(setups));
  return { lessons: setups };
};

/**
 * The set-ups the learner saved, by lesson id, read from the device. They
 * change only by `saveSetup`, `unsaveSetup` and `keepMeasure`, or by another
 * tab saving (`SavedSetupsSync`).
 *
 * ```ts
 * const setups = useSuspense(getSavedSetups).lessons['stafford'];
 * ```
 */
export const getSavedSetups = new Endpoint(async () => ({ lessons: saved() }), {
  schema: DeviceSetups,
  name: 'getSavedSetups',
  dataExpiryLength: Infinity,
});

/** No saved set-ups, the same each render. */
const NO_SETUPS: readonly SavedSetup[] = [];

/**
 * The set-ups the learner saved, asked for by lesson id (`getSavedSetups`): none
 * until the device answers, so a screen plays a lesson's own marks alone
 * meanwhile. The same function, and the same array of a lesson, while they stay.
 *
 * ```ts
 * const savedIn = useSavedIn();
 * const saved = lessons.map(({ id }) => savedIn(id));
 * ```
 */
export function useSavedIn(): (id: string | undefined) => readonly SavedSetup[] {
  const lessons = useDLE(getSavedSetups).data?.lessons;
  return useCallback((id) => (id && lessons?.[id]) || NO_SETUPS, [lessons]);
}

/** The guides of a game in both forms its readers take, along one path. */
export interface GuidesPlayed {
  /** Its lessons as they ship. */
  readonly shipped: GameGuides;
  /** Its lessons with the learner's set-ups in them (`playedGuides`). */
  readonly played: GameGuides;
}

/** `guides` as they ship, along the path the learner's set-ups in them give it, and as played. */
function withPlayed(
  guides: GameGuides,
  savedIn: (id: string) => readonly SavedSetup[],
): GuidesPlayed {
  const played = playedGuides(guides, savedIn);
  return { shipped: { ...guides, path: played.path }, played };
}

/**
 * The game's guides `loaded`, with the lesson of each the learner saved a set-up in
 * (`useSavedGuides`).
 */
export function useGuidesPlayed(
  loaded: GameGuides,
  savedIn: (id: string) => readonly SavedSetup[],
): GuidesPlayed {
  const guides = useSavedGuides(loaded, (id) => savedIn(id).length > 0);
  return useMemo(() => withPlayed(guides, savedIn), [guides, savedIn]);
}

/**
 * `useGuidesPlayed`'s `guides` for the board after `ply` moves, with the lessons of the others there
 * once they load (`useGuidesBeside`). The lesson screen and the review list a position's moves alike by it.
 */
export function useGuidesShown({ shipped, played }: GuidesPlayed, ply: number): GuidesPlayed {
  return { shipped: useGuidesBeside(shipped, ply), played: useGuidesBeside(played, ply) };
}

/**
 * The set-up saved at `key` in the lesson `lesson` (`getSavedSetups`): null
 * where there is none, and undefined until the device answers or where asked none.
 *
 * ```ts
 * const setup = useSavedSetup({ lesson: 'stafford', key });
 * ```
 */
export function useSavedSetup(
  at: { readonly lesson: string; readonly key: PositionKey } | undefined,
): SavedSetup | null | undefined {
  const lessons = useDLE(getSavedSetups).data?.lessons;
  if (!at || !lessons) return undefined;
  return lessons[at.lesson]?.find((setup) => savedKey(setup) === at.key) ?? null;
}

/**
 * Saves `setup` among the lesson `lesson`'s, in place of one at its set-up.
 * It adds to what the device has saved at that moment, so set-ups another
 * tab saved are kept.
 *
 * ```ts
 * ctrl.fetch(saveSetup, { lesson: 'stafford', setup: estimatedSetup(from, setup, source) });
 * ```
 */
export const saveSetup = new Endpoint(
  async ({ lesson, setup }: { lesson: string; setup: SavedSetup }) =>
    save(withSaved(saved(), lesson, setup)),
  { schema: DeviceSetups, sideEffect: true, name: 'saveSetup' },
);

/**
 * Forgets the lesson `lesson`'s saved set-up at `key` (`savedKey`), the
 * inverse of `saveSetup`.
 *
 * ```ts
 * ctrl.fetch(unsaveSetup, { lesson: 'stafford', key });
 * ```
 */
export const unsaveSetup = new Endpoint(
  async ({ lesson, key }: { lesson: string; key: PositionKey }) =>
    save(withoutSaved(saved(), lesson, key)),
  { schema: DeviceSetups, sideEffect: true, name: 'unsaveSetup' },
);

/**
 * Keeps `measured`, a saved set-up with its whole measure (`withMeasure`), in place of
 * the one that needed it saved at its set-up from the same source; a set-up
 * forgotten meanwhile stays forgotten (`withMeasured`).
 *
 * ```ts
 * ctrl.fetch(keepMeasure, { lesson: 'stafford', measured: withMeasure(seed, measure) });
 * ```
 */
export const keepMeasure = new Endpoint(
  async ({ lesson, measured }: { lesson: string; measured: SavedSetup }) =>
    save(withMeasured(saved(), lesson, measured)),
  { schema: DeviceSetups, sideEffect: true, name: 'keepMeasure' },
);

/** Takes in the set-ups another tab saves, so each tab lists the set-ups saved in all of them (`StorageSync`). */
export class SavedSetupsSync extends StorageSync {
  constructor() {
    super(KEY, (controller) => controller.setResponse(getSavedSetups, { lessons: saved() }));
  }
}
