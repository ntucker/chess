import { useController } from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { use, useEffect, useMemo, useState } from 'react';

import { useHeldState, useInFront } from '@/context/inFront';
import { lessonsAgainst, type OwnTrap, ownTraps, worstTraps } from '@/profile/ownTraps';
import type { Failure } from '@/profile/failure';
import { describeOpponent } from '@/opponent/opponent';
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
 * reads the lesson past the store, which would keep it: a page asks a dozen,
 * each some megabytes, which is more than a phone has room for.
 */
async function findOwnTraps({ lesson, profile }: OwnTrapsAsk, stop?: AbortSignal) {
  // A copy, since what is worked out from a lesson is kept as long as its object, and a browser
  // keeps the file's for good.
  const read = { ...(await readLessonFile(lesson)) };
  return inSlices(ownTraps(read, profile.games, knownLevel(profile) ?? ASSUMED), stop);
}

/** The learner's level, where any of their games is rated. */
const knownLevel = ({ site, games }: Profile) => levelFor(site, profileRating(games));
/** Whose moves count where theirs is not known. */
const ASSUMED = DEFAULT_SETTINGS.opponent;

/** `findOwnTraps`, kept. */
const getOwnTraps = new Endpoint((ask: OwnTrapsAsk) => findOwnTraps(ask), {
  name: 'getOwnTraps',
  // A site's games never change, so the newest, the oldest and how many there are name them.
  key: ({ lesson, profile }: OwnTrapsAsk) =>
    `getOwnTraps ${profileKey(profile)} ${lesson} ${profile.games[0]?.at} ${profile.games.at(-1)?.at} ${profile.games.length}`,
  dataExpiryLength: Infinity,
});

/**
 * The traps opponents could set for the learner whose games are `profile`,
 * one lesson read at a time, only while they show. They come all at once,
 * since another lesson's costlier trap would push out one being read about,
 * and stay while games that arrived later are looked through.
 */
export function useOwnTraps(profile: Profile) {
  const ctrl = useController();
  const state = useHeldState();
  const inFront = useInFront();
  const index = use(LessonIndexContext);
  // Kept by hand: each depth of a search on the page renders this again.
  const lessons = useMemo(() => lessonsAgainst(index, profile.games), [index, profile]);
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
  const next = inFront ? waiting[0]?.lesson : undefined;
  // Not a hook's fetch, which would go on once the page or these games are left: a lesson keeps a phone busy for a second.
  useEffect(() => {
    if (!next) return undefined;
    const ask = { lesson: next, profile };
    const stop = new AbortController();
    findOwnTraps(ask, stop.signal).then<unknown, unknown>(
      (found) => ctrl.setResponse(getOwnTraps, ask, found),
      (error: Error) => stop.signal.aborted || ctrl.setError(getOwnTraps, ask, error),
    );
    return () => stop.abort();
  }, [ctrl, next, profile]);

  // What the last look through every lesson found; one that had failed may answer when asked again.
  const [whole, setWhole] = useState<{
    readonly profile: Profile;
    readonly failed: number;
    readonly traps: readonly OwnTrap[];
  }>();
  if (!waiting.length && (whole?.profile !== profile || whole.failed !== failed.length))
    setWhole({ profile, failed: failed.length, traps: worstTraps(traps) });
  return {
    traps: whole?.traps ?? [],
    /** The rating of the players `traps` counts, where the games these were found by don't tell the learner's level. */
    assumed: knownLevel(whole?.profile ?? profile) ? undefined : describeOpponent(ASSUMED).rating,
    /** How many openings are still to be looked through. */
    left: waiting.length,
    /** Why some could not be, if any. */
    failed,
  };
}
