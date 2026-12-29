import type { Controller } from '@data-client/react';
import { useController, useDLE, useQuery } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';
import { useMemo, useState } from 'react';

import { useInFront } from '@/context/inFront';
import { clearStorage, readStorage, remakeableKey, writeStorage } from '@/context/storage';
import { moverAt } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import { type Expectation, maiaExpects } from '@/maia/engine';
import type { MaiaRating } from '@/maia/ratings';
import {
  type Guess,
  type GuessedMoves,
  guesses,
  guessRating,
  habitRating,
  type Habits,
  habitsText,
  levelRatings,
  likely,
  parseHabits,
  partRead,
  positionsLike,
  unread,
  withReadings,
} from '@/profile/habits';
import {
  type ProfileGames,
  type ProfileId,
  profileKey,
  profileStorageKey,
} from '@/profile/profile';
import { RETRY_AFTER_MS } from '@/sites/answer';
import { inTurn } from '@/sites/turn';

import { estimateKey, getMaiaShares, MaiaEstimate } from './maia';
import { changingProfiles, savedProfile } from './savedProfile';

/** Where a person's habits are kept (`habitsText`), apart from their games, which are written far more often. */
const keyOf = (id: ProfileId) => remakeableKey(`habits/${profileKey(id)}`);

/** A person's habits on the device (src/profile/habits.ts). */
export class PersonHabits extends Entity implements Habits {
  readonly site: ProfileId['site'] = 'lichess';
  readonly name: string = '';
  readonly rating: MaiaRating | undefined = undefined;
  readonly readings: Habits['readings'] = {};

  pk() {
    return profileKey(this);
  }

  static key = 'PersonHabits';
}

const idOf = ({ site, name }: ProfileId): ProfileId => ({ site, name });

const saved = (id: ProfileId): Habits =>
  parseHabits(readStorage(keyOf(id)) ?? '') ?? { ...idOf(id), rating: undefined, readings: {} };

/** What is known of `id`'s habits so far, which `useHabitsLoading` adds to. */
export const getHabits = new Endpoint(async (id: ProfileId) => saved(id), {
  schema: PersonHabits,
  name: 'getHabits',
  dataExpiryLength: Infinity,
});

/** Takes `id`'s habits off the device; whoever calls it takes their games too, so that a batch on its way isn't saved (`keep`). */
export const forgetHabits = (id: ProfileId) => clearStorage(keyOf(id));

/** Whether `id`'s games are on the device: they may have been removed, here or in another tab. */
const isKept = (id: ProfileId) => !!readStorage(profileStorageKey(id));

/** How many positions are read before they are saved: a phone's 10 seconds of work, lost if the app closes meanwhile. */
const BATCH = 25;

/**
 * Adds what was `read` to `id`'s habits on the device, and answers with them;
 * undefined when they were removed. It goes by their games there now, since
 * they may have been added again meanwhile. With none there, since later
 * people's games took their room, it leaves the habits as they were.
 */
function keep(
  id: ProfileId,
  rating: MaiaRating,
  read: readonly (readonly [position: string, Expectation])[],
): Habits | undefined {
  const now = savedProfile(id);
  if (!now) return undefined;
  if (!read.length || !now.games.length) return saved(id);
  const habits = withReadings(saved(id), now, rating, read);
  writeStorage(keyOf(id), habitsText(habits));
  return habits;
}

/** The positions of `profile`'s games to read next: `next` names the first. */
interface HabitsBatch {
  readonly profile: ProfileGames;
  readonly rating: MaiaRating;
  readonly next: string;
}

/**
 * Has Maia read the next `BATCH` positions of a person's games, saved with
 * the others. One position at a time, so that what Maia is asked for
 * meanwhile waits for one of these at most. Two tabs take turns, and one
 * whose batch the other has read by then reads the one after it. What is read
 * before a failure is saved too, and counts once a later batch answers; what is
 * read of a person removed meanwhile isn't.
 */
const readHabits = new Endpoint(
  ({ profile, rating }: HabitsBatch) =>
    inTurn(keyOf(profile), async () => {
      const read: [string, Expectation][] = [];
      let habits: Habits | undefined;
      try {
        for (const { position, line } of unread(profile, saved(profile), rating).slice(0, BATCH)) {
          if (!isKept(profile)) break;
          read.push([position, await maiaExpects(rating, line)]);
        }
      } finally {
        habits = await changingProfiles(() => keep(profile, rating, read));
      }
      return habits ? [habits] : [];
    }),
  {
    // In a list, since a batch of a person removed meanwhile answers with none.
    schema: [PersonHabits],
    name: 'readHabits',
    key: ({ profile, rating, next }: HabitsBatch) =>
      `readHabits ${profileKey(profile)} ${rating} ${next}`,
    // What it answers is in the habits, so a batch asked for again (the person
    // was forgotten and added again) is read again: within this second of its
    // last answer, only once something mounts the loading anew.
    dataExpiryLength: 1000,
    errorExpiryLength: RETRY_AFTER_MS,
  },
);

/**
 * Reads the positions of `profile`'s games that no guess can use yet, batch
 * after batch for as long as it is mounted. `retry` asks again for the batch
 * that failed.
 */
export function useHabitsLoading(profile: ProfileGames | undefined) {
  const ctrl = useController();
  const habits = useDLE(getHabits, profile ? idOf(profile) : null).data;
  const batch = profile && habits && nextBatch(profile, habits);
  const { error } = useDLE(readHabits, batch ?? null);
  return {
    error,
    retry: async () => {
      if (batch) await ctrl.fetch(readHabits, batch).catch(() => {});
    },
  };
}

function nextBatch(profile: ProfileGames, habits: Habits): HabitsBatch | undefined {
  const rating = habitRating(profile, habits.rating);
  const next = unread(profile, habits, rating).at(0);
  return next && { profile, rating, next: next.position };
}

/**
 * What `profile` would likely play after a line where none of their games is,
 * from their habits as far as they are read; nothing where no position of
 * theirs is like it.
 */
export const habitGuesses =
  (ctrl: Controller, profile: ProfileGames) =>
  async (line: readonly string[]): Promise<readonly Guess[]> => {
    const habits = await ctrl.fetchIfStale(getHabits, idOf(profile));
    const readAt = guessRating(habits, profile, line.length);
    if (readAt === undefined) return [];
    const estimate = (rating: MaiaRating) =>
      ctrl.fetchIfStale(getMaiaShares, estimateKey(rating, line));
    const { fingerprint } = await estimate(readAt);
    const alike = positionsLike(habits, profile, moverAt(line.length), fingerprint);
    if (!alike.length) return [];
    const level = await Promise.all(levelRatings(readAt).map(estimate));
    return likely(
      guesses(
        alike,
        level.map(({ shares }) => shares),
      ),
    );
  };

/** How many of a person's positions, from 0 to 1, are read before a list shows guesses. */
const ENOUGH_READ = 0.5;

/**
 * How likely `profile` is to play each move where `line` leads (`guesses`),
 * from their habits as far as they are read, for a list to show while
 * `wanted`: none yet until Maia has answered, and undefined where nothing
 * tells, or Maia fails. It asks only while its screen is in front. The first
 * positions read tell too little (`ENOUGH_READ`), and every batch changes the
 * order, so the guesses stay as they first were after `line` until all are read.
 */
export function useGuesses(
  profile: ProfileGames | undefined,
  line: readonly Uci[],
  wanted: boolean,
): GuessedMoves | undefined {
  const habits = useDLE(getHabits, wanted && profile ? idOf(profile) : null).data;
  const read = habits && profile ? partRead(profile, habits) : 0;
  const rating =
    habits && profile && read >= ENOUGH_READ
      ? guessRating(habits, profile, line.length)
      : undefined;
  const here = useEstimate(rating, line);
  const fingerprint = here.data?.fingerprint;
  const alikeSoFar = useMemo(
    () =>
      habits &&
      profile &&
      fingerprint &&
      positionsLike(habits, profile, moverAt(line.length), fingerprint),
    [habits, profile, fingerprint, line.length],
  );
  const where = profile && `${profileKey(profile)} ${rating} ${line.join(' ')}`;
  const first = useFirstWhile(read < 1, where, alikeSoFar?.length ? alikeSoFar : undefined);
  const alike = first ?? alikeSoFar;
  // The other levels only where they are needed, as each answer takes a phone half a second.
  const [below, at, above] = rating !== undefined && alike?.length ? levelRatings(rating) : [];
  const low = useEstimate(below, line);
  const middle = useEstimate(at, line);
  const high = useEstimate(above, line);
  const failed = [here, low, middle, high].some(({ error }) => error);
  const [lowShares, middleShares, highShares] = [low, middle, high].map(({ data }) => data?.shares);
  return useMemo(() => {
    if (rating === undefined || failed || alike?.length === 0) return undefined;
    const answered = alike && lowShares && middleShares && highShares;
    return {
      rating,
      guesses: answered ? guesses(alike, [lowShares, middleShares, highShares]) : [],
    };
  }, [rating, failed, alike, lowShares, middleShares, highShares]);
}

/** The first `value` there was of `what`, for as long as it is `growing`; the latest otherwise. */
function useFirstWhile<T>(growing: boolean, what: string | undefined, value: T | undefined) {
  const [first, setFirst] = useState({ what, value });
  const kept = growing && first.what === what ? (first.value ?? value) : value;
  if (first.what !== what || first.value !== kept) setFirst({ what, value: kept });
  return kept;
}

/** What Maia at `rating` expects after `line`, asked for while the screen is in front; nothing without a rating. */
function useEstimate(rating: MaiaRating | undefined, line: readonly Uci[]) {
  const inFront = useInFront();
  const key = rating === undefined ? null : estimateKey(rating, line);
  const { error } = useDLE(getMaiaShares, inFront ? key : null);
  return { data: useQuery(MaiaEstimate, key), error };
}
