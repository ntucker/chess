import type { Controller } from '@data-client/react';
import { useController, useDLE, useQuery } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';

import { clearStorage, readStorage, remakeableKey, writeStorage } from '@/context/storage';
import { type Color, moverAt } from '@/game/replay';
import { type Expectation, maiaExpects } from '@/maia/engine';
import type { MaiaRating } from '@/maia/ratings';
import {
  type Guess,
  GUESSED_PLIES,
  guesses,
  habitRating,
  type Habits,
  habitsText,
  levelRatings,
  parseHabits,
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

import { estimateKey, getMaiaShares } from './maia';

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

const saved = ({ site, name }: ProfileId): Habits =>
  parseHabits(readStorage(keyOf({ site, name })) ?? '') ?? {
    site,
    name,
    rating: undefined,
    readings: {},
  };

/** What is known of `id`'s habits so far, which `useHabitsLoading` adds to. */
export const getHabits = new Endpoint(async (id: ProfileId) => saved(id), {
  schema: PersonHabits,
  name: 'getHabits',
  dataExpiryLength: Infinity,
});

/** Takes `id`'s habits off the device. Their games go first, so that a batch on its way isn't saved (`isKept`). */
export const forgetHabits = (id: ProfileId) => clearStorage(keyOf(id));

/** Whether `id`'s games are on the device: they may have been removed, here or in another tab. */
const isKept = (id: ProfileId) => !!readStorage(profileStorageKey(id));

/** How many positions are read before they are saved: a phone's 10 seconds of work, lost if the app closes meanwhile. */
const BATCH = 25;

/** The positions of `profile`'s games to read next: `next` names the first. */
interface HabitsBatch {
  readonly profile: ProfileGames;
  readonly rating: MaiaRating;
  readonly next: string;
}

/**
 * Has Maia read the next `BATCH` positions of a person's games, saved with
 * the others. One position at a time, so that a move Maia is asked for
 * meanwhile waits for one of these at most. Two tabs take turns, and one
 * whose batch the other has read by then reads the one after it. What is read
 * before a failure is saved too; what is read of a person removed meanwhile isn't.
 */
const readHabits = new Endpoint(
  ({ profile, rating }: HabitsBatch) =>
    inTurn(keyOf(profile), async () => {
      const before = saved(profile);
      const read: [string, Expectation][] = [];
      const save = () => {
        if (!isKept(profile)) return [];
        const habits = withReadings(before, profile, rating, read);
        writeStorage(keyOf(profile), habitsText(habits));
        return [habits];
      };
      try {
        for (const { position, line } of unread(profile, before, rating, BATCH)) {
          if (!isKept(profile)) break;
          read.push([position, await maiaExpects(rating, line)]);
        }
      } catch (error) {
        if (read.length) save();
        throw error;
      }
      return save();
    }),
  {
    // In a list, as for `loadProfilePage`.
    schema: [PersonHabits],
    name: 'readHabits',
    key: ({ profile, rating, next }: HabitsBatch) =>
      `readHabits ${profileKey(profile)} ${rating} ${next}`,
    // What it answers is in the habits, so a batch asked for again (the person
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
  const next = unread(profile, habits, rating, 1).at(0);
  return next && { profile, rating, next: next.position };
}

const idOf = ({ site, name }: ProfileId): ProfileId => ({ site, name });

/** What names a guess (`HabitGuess`): whose, and the moves played so far, joined by spaces. */
const guessKey = ({ site, name }: ProfileId, line: readonly string[]) => ({
  site,
  name,
  moves: line.join(' '),
});

/** The moves a person would likely play after a line, as `habitGuesses` worked them out for their reply. */
export class HabitGuess extends Entity {
  readonly site: ProfileId['site'] = 'lichess';
  readonly name: string = '';
  readonly moves: string = '';
  readonly guesses: readonly Guess[] = [];

  pk() {
    return `${profileKey(this)} ${this.moves}`;
  }

  static key = 'HabitGuess';
}

/** Whether `profile`'s last move in `line`, where they play `side`, was guessed (`habitGuesses`) this visit. */
export function useGuessed(
  profile: ProfileId | undefined,
  side: Color,
  line: readonly string[],
): boolean {
  const last = line.findLastIndex((_, ply) => moverAt(ply) === side);
  const asked = profile && last !== -1 ? guessKey(profile, line.slice(0, last)) : null;
  const guess = useQuery(HabitGuess, asked);
  return !!guess?.guesses.some(({ uci }) => uci === line[last]);
}

/**
 * What `profile` would likely play after a line where none of their games is,
 * from their habits as far as they are read; nothing where no position of
 * theirs is like it. The store keeps each answer (`HabitGuess`).
 */
export const habitGuesses =
  (ctrl: Controller, profile: ProfileGames) =>
  async (line: readonly string[]): Promise<readonly Guess[]> => {
    const habits = await ctrl.fetchIfStale(getHabits, idOf(profile));
    if (habits.rating === undefined || line.length >= GUESSED_PLIES) return [];
    const estimate = (rating: MaiaRating) =>
      ctrl.fetchIfStale(getMaiaShares, estimateKey(rating, line));
    const { fingerprint } = await estimate(habits.rating);
    const alike = positionsLike(habits, profile, moverAt(line.length), fingerprint);
    if (!alike.length) return [];
    const level = await Promise.all(levelRatings(habits.rating).map(estimate));
    const guessed = guesses(
      alike,
      level.map(({ shares }) => shares),
    );
    const key = guessKey(profile, line);
    void ctrl.set(HabitGuess, key, { ...key, guesses: guessed });
    return guessed;
  };
