import { useController, useDLE } from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { use, useMemo, useState } from 'react';

import { useHeldState } from '@/context/inFront';
import { lessonsAgainst, type OwnTrap, ownTraps, worstTraps } from '@/profile/ownTraps';
import type { Failure } from '@/profile/failure';
import { levelFor, profileKey, profileRating } from '@/profile/profile';
import { DEFAULT_SETTINGS } from '@/settings/settings';
import { inSlices } from '@/slices';

import { readLessonFile, type LessonId, LessonIndexContext } from './lesson';
import type { Profile } from './profiles';

/** The traps of one lesson that could be set for a learner. */
interface OwnTrapsAsk {
  readonly lesson: LessonId;
  readonly profile: Profile;
}

/**
 * The traps of a lesson that could be set for a learner (`ownTraps`). It
 * reads the lesson past the store, which would keep it: a dozen of them, each
 * some megabytes, is more than a phone has room for.
 */
const getOwnTraps = new Endpoint(
  async ({ lesson, profile: { site, games } }: OwnTrapsAsk) => {
    const level = levelFor(site, profileRating(games)) ?? DEFAULT_SETTINGS.opponent;
    return inSlices(ownTraps(await readLessonFile(lesson), games, level));
  },
  {
    name: 'getOwnTraps',
    // Their newest game and how many there are name the games: more of them ask afresh.
    key: ({ lesson, profile }: OwnTrapsAsk) =>
      `getOwnTraps ${profileKey(profile)} ${lesson} ${profile.games[0]?.at} ${profile.games.length}`,
    dataExpiryLength: Infinity,
  },
);

/**
 * The traps opponents could set for the learner whose games are `profile`,
 * one lesson read at a time. They come all at once, since another lesson's
 * costlier trap would push out one being read about, and stay while games that
 * arrived later are looked through.
 */
export function useOwnTraps(profile: Profile) {
  const ctrl = useController();
  const state = useHeldState();
  const index = use(LessonIndexContext);
  // Kept by hand: each depth of a search on the page renders this again.
  const against = useMemo(
    () => ({ profile, lessons: lessonsAgainst(index, profile.games) }),
    [index, profile],
  );
  const lookThrough = ({ profile, lessons }: typeof against) => {
    const traps: OwnTrap[] = [];
    const waiting: OwnTrapsAsk[] = [];
    const failed: Failure[] = [];
    for (const lesson of lessons) {
      const ask = { lesson, profile };
      const found = ctrl.getResponse(getOwnTraps, ask, state).data;
      const error = found ? undefined : ctrl.getError(getOwnTraps, ask, state);
      if (found) traps.push(...found);
      else if (error) failed.push({ error, retry: () => ctrl.invalidate(getOwnTraps, ask) });
      else waiting.push(ask);
    }
    return { traps, waiting, failed };
  };
  const { waiting, failed } = lookThrough(against);
  useDLE(getOwnTraps, waiting[0] ?? null);

  // The last games every lesson was looked through for.
  const [whole, setWhole] = useState<typeof against>();
  if (!waiting.length && whole !== against) setWhole(against);
  return {
    traps: worstTraps(whole ? lookThrough(whole).traps : []),
    /** How many openings are still to be looked through. */
    left: waiting.length,
    /** Why some could not be, if any. */
    failed,
  };
}
