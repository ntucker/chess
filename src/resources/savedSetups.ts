import { useDLE } from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { useCallback, useMemo } from 'react';

import { readStorage, storageKey, writeStorage } from '@/context/storage';
import type { GameGuides, GuidesPlayed } from '@/lesson/guides';
import type { PositionKey } from '@/lesson/lesson';
import {
  parseSavedSetups,
  playedGuides,
  savedKey,
  type SavedSetup,
  type SavedSetups,
  savedSetupsText,
  throughSaved,
  withMeasured,
  withoutSaved,
  withSaved,
} from '@/opportunity/saved';

import { KeptEntity } from './keptEntity';
import { type LessonId, useGuidesBeside, useSavedGuides } from './lesson';
import { StorageSync } from './storageSync';

/** Where the saved set-ups are kept (`savedSetupsText`), under the name the first saved finds took. */
const KEY = storageKey('finds');

/** The set-ups the device keeps (src/opportunity/saved.ts), by lesson id: one record for every lesson. */
export class DeviceSetups extends KeptEntity {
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

/**
 * The game's guides `loaded`, with the lesson of each the learner saved a set-up in
 * (`useSavedGuides`) and, for the board after `ply` moves, those of the others there once they load
 * (`useGuidesBeside`), with those still `missing`. The lesson screen and the review list a
 * position's moves alike by it.
 *
 * ```ts
 * const { both, missing } = useGuidesPlayed(guides, useSavedIn(), ply);
 * ```
 */
export function useGuidesPlayed(
  loaded: GameGuides,
  savedIn: (id: string) => readonly SavedSetup[],
  ply?: number,
): { readonly both: GuidesPlayed; readonly missing: readonly LessonId[] } {
  // A saved set-up's line can bring its guide to the board too, which loads as the others do.
  const through = useMemo(
    () => ({ ...loaded, path: throughSaved(loaded, savedIn) }),
    [loaded, savedIn],
  );
  const own = useSavedGuides(through, (id) => savedIn(id).length > 0);
  const ownPlayed = useMemo(() => playedGuides(own, savedIn), [own, savedIn]);
  const { guides, missing } = useGuidesBeside(
    own,
    ply === undefined ? [] : ownPlayed.path.steps[ply].guides,
  );
  const both = useMemo(() => {
    // The same guides where none loaded beside them.
    const played = guides === own ? ownPlayed : playedGuides(guides, savedIn);
    return { shipped: { ...guides, path: played.path }, played };
  }, [guides, own, ownPlayed, savedIn]);
  return { both, missing };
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
 * Forgets the saved set-up at `key` (`savedKey`), the inverse of `saveSetup`: in each lesson
 * that has it, since the learner sees one.
 *
 * ```ts
 * ctrl.fetch(unsaveSetup, { key });
 * ```
 */
export const unsaveSetup = new Endpoint(
  async ({ key }: { key: PositionKey }) => save(withoutSaved(saved(), key)),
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
