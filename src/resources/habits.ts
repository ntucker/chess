import type { Controller } from '@data-client/react';
import { useController, useDLE, useQuery } from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { useMemo, useState } from 'react';

import { useInFront } from '@/context/inFront';
import {
  clearStorage,
  clearUnsaved,
  readStorage,
  remakeableKey,
  writeStorage,
} from '@/context/storage';
import { moverAt } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import { maiaExpects } from '@/maia/engine';
import type { Expectation } from '@/maia/maia';
import type { MaiaRating } from '@/maia/ratings';
import {
  type AccountHabits,
  type Guess,
  type GuessedMoves,
  guesses,
  guessRating,
  habitGames,
  habitRating,
  type Habits,
  habitsOfAll,
  habitsText,
  levelRatings,
  likely,
  parseHabits,
  partRead,
  positionsLike,
  unread,
  withReadings,
} from '@/profile/habits';
import { accountsOf, type PersonGames, type PersonId, personKey } from '@/profile/person';
import { gameKey, idOf, type ProfileId, profileKey, profileStorageKey } from '@/profile/profile';
import { RETRY_AFTER_MS } from '@/sites/answer';
import { inTurn } from '@/sites/turn';

import { KeptEntity } from './keptEntity';
import { estimateKey, getMaiaShares, MaiaEstimate } from './maia';
import { changingProfiles, savedProfile } from './savedProfile';

/**
 * Where the habits of `account` (its `profileKey`) are kept (`habitsText`),
 * apart from its games, which are written far more often.
 */
const keyOf = (account: string) => remakeableKey(`habits/${account}`);

/** An account's habits on the device (src/profile/habits.ts). */
export class ProfileHabits extends KeptEntity implements AccountHabits {
  readonly site: ProfileId['site'] = 'lichess';
  readonly name: string = '';
  readonly rating: MaiaRating | undefined = undefined;
  readonly readings: Habits['readings'] = {};

  pk() {
    return profileKey(this);
  }

  static key = 'ProfileHabits';
}

const saved = (id: ProfileId): AccountHabits =>
  parseHabits(readStorage(keyOf(profileKey(id))) ?? '') ?? {
    ...idOf(id),
    rating: undefined,
    readings: {},
  };

/** What is known of a person's habits so far, account by account, which `useHabitsLoading` adds to. */
const getHabits = new Endpoint(async (person: PersonId) => savedOf(person), {
  schema: [ProfileHabits],
  name: 'getHabits',
  key: (person: PersonId) => `getHabits ${personKey(person)}`,
  dataExpiryLength: Infinity,
});

const savedOf = (person: PersonId) => accountsOf(person).map(saved);

/** Takes `id`'s habits off the device; whoever calls it takes its games too, so that a batch on its way isn't saved (`keep`). */
export const forgetHabits = (id: ProfileId) => clearStorage(keyOf(profileKey(id)));

/** Forgets what this tab has of the habits of `account` (its `profileKey`), which another tab removed. */
export function habitsRemoved(ctrl: Controller, account: string) {
  clearUnsaved(keyOf(account));
  ctrl.invalidateAll({
    testKey: (key) => {
      const [name, ...accounts] = key.split(' ');
      return name === getHabits.name && accounts.includes(account);
    },
  });
}

/** Whether `id`'s games are on the device: they may have been removed, here or in another tab. */
const isKept = (id: ProfileId) => !!readStorage(profileStorageKey(id));

/** How many positions are read before they are saved: a phone's 10 seconds of work, lost if the app closes meanwhile. */
const BATCH = 25;

/**
 * Adds what was `read` in `id`'s games to its habits on the device, unless it
 * was removed. It goes by the games there now, since the account may have been
 * added again meanwhile, or be another person's. With none there, since later
 * people's games took their room, it leaves the habits as they were.
 */
function keep(
  id: ProfileId,
  rating: MaiaRating,
  read: readonly (readonly [position: string, Expectation])[],
) {
  const games = savedProfile(id)?.games ?? [];
  if (!games.length) return;
  const key = keyOf(profileKey(id));
  const text = habitsText(withReadings(saved(id), games, rating, read));
  // Unchanged, they aren't saved again: on a full device that takes another account's off it.
  if (text !== readStorage(key)) writeStorage(key, text);
}

/** The positions of `profile`'s games to read next: `next` names the first. */
interface HabitsBatch {
  readonly profile: PersonGames;
  readonly rating: MaiaRating;
  readonly next: string;
}

/**
 * Has Maia read the next `BATCH` positions of a person's games, saved with
 * the others. One position at a time, so that what Maia is asked for
 * meanwhile waits for one of these at most. Batches take turns, in all tabs,
 * and one whose positions another has read by then, as when an account it was
 * for joins a person, reads those after them. What is read before a failure is
 * saved too, and counts once a later batch answers; what is read of an account
 * removed meanwhile isn't.
 */
const readHabits = new Endpoint(
  ({ profile, rating }: HabitsBatch) =>
    inTurn('habits', async () => {
      const read: [string, Expectation][] = [];
      const accounts = accountsOf(profile);
      const before = habitsOfAll(savedOf(profile), profile);
      try {
        for (const { position, line } of unread(profile, before, rating).slice(0, BATCH)) {
          if (!accounts.some(isKept)) break;
          read.push([position, await maiaExpects(rating, line)]);
        }
      } finally {
        if (read.length) {
          await changingProfiles(() => accounts.forEach((id) => keep(id, rating, read)));
        }
      }
      return accounts.filter(isKept).map(saved);
    }),
  {
    // One for each account still kept.
    schema: [ProfileHabits],
    name: 'readHabits',
    key: ({ profile, rating, next }: HabitsBatch) =>
      `readHabits ${personKey(profile)} ${rating} ${next}`,
    // What it answers is in the habits, so a batch asked for again (an account
    // was forgotten and added again) is read again.
    dataExpiryLength: 1000,
    errorExpiryLength: RETRY_AFTER_MS,
  },
);

/**
 * Reads the positions of `profile`'s games that no guess can use yet, batch
 * after batch for as long as it is mounted. `retry` asks again for the batch
 * that failed.
 */
export function useHabitsLoading(profile: PersonGames | undefined) {
  const ctrl = useController();
  const habits = useDLE(getHabits, profile ?? null).data;
  const batch = profile && habits && nextBatch(profile, habitsOfAll(habits, profile));
  const { error } = useDLE(readHabits, batch ?? null);
  return {
    error,
    retry: async () => {
      if (batch) await ctrl.fetch(readHabits, batch).catch(() => {});
    },
  };
}

function nextBatch(profile: PersonGames, habits: Habits): HabitsBatch | undefined {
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
  (ctrl: Controller, profile: PersonGames) =>
  async (line: readonly string[]): Promise<readonly Guess[]> => {
    const habits = habitsOfAll(await ctrl.fetchIfStale(getHabits, profile), profile);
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

/**
 * How likely `profile` is to play each move where `line` leads (`guesses`),
 * from their habits as far as they are read, for a list to show while
 * `wanted`: none yet until Maia has answered, and undefined where nothing
 * tells, or Maia fails. It asks only while its screen is in front. Every batch
 * read changes the order, so the guesses stay as they first were after `line`
 * until all are read, or their games change.
 */
export function useHabitGuesses(
  profile: PersonGames | undefined,
  line: readonly Uci[],
  wanted: boolean,
): GuessedMoves | undefined {
  const accounts = useDLE(getHabits, wanted && profile ? profile : null).data;
  const habits = useMemo(
    () => accounts && profile && habitsOfAll(accounts, profile),
    [accounts, profile],
  );
  const readAll = !!habits && !!profile && partRead(profile, habits) === 1;
  const rating = habits && profile && guessRating(habits, profile, line.length);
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
  // The games by their names, as their list is a new one with each page of older games, and each look for
  // newer ones; and the person, as whoever they played has the same games.
  const sample = useMemo(
    () => profile && [personKey(profile), ...habitGames(profile.games).map(gameKey)].join(),
    [profile],
  );
  const first = useFirstWhile(
    !readAll,
    [sample, rating, line.join(' ')].join(' '),
    alikeSoFar?.length ? alikeSoFar : undefined,
  );
  const alike = first ?? alikeSoFar;
  // The other levels only where they are needed, as each answer takes a phone half a second.
  const [below, , above] = rating !== undefined && alike?.length ? levelRatings(rating) : [];
  const low = useEstimate(below, line);
  const high = useEstimate(above, line);
  const failed = [low, here, high].some(({ error }) => error);
  const [lowShares, middleShares, highShares] = [low, here, high].map(({ data }) => data?.shares);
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
function useFirstWhile<T>(growing: boolean, what: string, value: T | undefined) {
  const [first, setFirst] = useState({ what, value });
  const kept = growing && first.what === what ? (first.value ?? value) : value;
  if (first.what !== what || first.value !== kept) setFirst({ what, value: kept });
  return kept;
}

/** What Maia at `rating` expects after `line`, asked for while the screen is in front; nothing without a rating. */
export function useEstimate(rating: MaiaRating | undefined, line: readonly Uci[]) {
  const inFront = useInFront();
  const key = rating === undefined ? null : estimateKey(rating, line);
  const { error } = useDLE(getMaiaShares, inFront ? key : null);
  return { data: useQuery(MaiaEstimate, key), error };
}
