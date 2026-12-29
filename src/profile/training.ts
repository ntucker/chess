/**
 * What a network learns from a person's games when the learner has it trained
 * on them (src/resources/training.ts): it starts as Maia at their level and
 * goes on to learn their own moves, so it guesses theirs where they have no
 * game, in the place of `habits.ts`.
 *
 * Measured with the first 12 moves of one chess.com player's games, in
 * positions of later games that were new to them: over moves 1 to 8 its
 * likeliest move was theirs 62% of the time after 500 games, 55% after 100 and
 * 52% after 50, and Maia's 47%. 1,000 games gave no more than 500.
 */
import { isObject, parseStoredObject } from '@/context/storage';
import type { Expectation } from '@/maia/engine';
import type { LearnedGame, Tuning } from '@/maia/tuning/tune';
import { isMaiaRating, type MaiaRating } from '@/maia/ratings';

import type { Guess } from './habits';
import { gamesOfAll } from './person';
import {
  parseProfileId,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  profileKey,
} from './profile';

/** How many of a person's newest games are learned at most. */
const TRAINING_GAMES = 500;

/** With fewer games than this a network learns too little to be worth the wait. */
export const FEWEST_GAMES = 50;

/** How many games it learned before come with each new one, so that it doesn't forget them. */
const OLDER_PER_NEW = 3;

/** An account whose games a network learned from. */
interface LearnedAccount extends ProfileId {
  /** When the newest of its games then had started, in seconds since 1970: later ones are new. */
  readonly until: number;
}

/** A network trained on a person, as the device keeps it. */
export interface Trained {
  /** Names the file its weights are in, which never change: training on more games makes another. */
  readonly network: string;
  /** The level it started at. */
  readonly rating: MaiaRating;
  /** How many games it learned from. */
  readonly games: number;
  readonly accounts: readonly LearnedAccount[];
}

type Accounts = readonly ProfileGames[];

/** The games of a person's `accounts` that came after `trained` learned from them, newest first: all of an account it knows nothing of. */
export function newGames(accounts: Accounts, trained: Trained): readonly ProfileGame[] {
  const until = new Map(trained.accounts.map((account) => [profileKey(account), account.until]));
  return gamesOfAll(accounts.map((account) => laterThan(account, until.get(profileKey(account)))));
}

const laterThan = (account: ProfileGames, until = 0): ProfileGames => ({
  ...account,
  games: account.games.filter(({ at }) => at > until),
});

/** What to teach a network, and what is known of it once it has learned that. */
export interface TrainingPlan {
  /** The trained network to go on from; undefined to start from Maia at `rating`. */
  readonly from: Trained | undefined;
  readonly rating: MaiaRating;
  readonly tuning: Tuning;
  /** How many games it will have learned from in all. */
  readonly games: number;
  readonly accounts: readonly LearnedAccount[];
}

/**
 * The plan to train on a person's `accounts` from Maia at `rating`, or, where
 * there is one already, to tune `trained` further to the games since. With as
 * many new games as it learned from before it starts over: going on from 100
 * games to 500 guessed 59% right, where starting over with the 500 guessed 62%.
 */
export function planTraining(
  accounts: Accounts,
  rating: MaiaRating,
  trained?: Trained,
): TrainingPlan {
  const all = gamesOfAll(accounts);
  const learned = accounts.map(({ site, name, games }) => ({ site, name, until: newestOf(games) }));
  const fresh = trained ? newGames(accounts, trained) : all;
  if (!trained || fresh.length >= trained.games) {
    const games = all.slice(0, TRAINING_GAMES);
    return {
      from: undefined,
      rating,
      tuning: { games: games.map(asLearned), passes: 2, rate: 2e-4 },
      games: games.length,
      accounts: learned,
    };
  }
  const isNew = new Set(fresh);
  const older = shuffled(all.filter((game) => !isNew.has(game)));
  return {
    from: trained,
    rating: trained.rating,
    // Gentler and shorter: more would lose what it knows of the older ones.
    tuning: {
      games: [...fresh, ...older.slice(0, OLDER_PER_NEW * fresh.length)].map(asLearned),
      passes: 1,
      rate: 1e-4,
    },
    games: trained.games + fresh.length,
    accounts: learned,
  };
}

/** Only what is learned from: the rest would cross to the web view as text. */
const asLearned = ({ side, moves }: ProfileGame): LearnedGame => ({ side, moves });

const newestOf = (games: readonly ProfileGame[]) => Math.max(0, ...games.map(({ at }) => at));

const shuffled = <T>(all: readonly T[]): readonly T[] =>
  all
    .map((one) => ({ one, at: Math.random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ one }) => one);

/** How likely they are to play each move, the likeliest first, from the `shares` their network gives. */
export const trainedGuesses = (shares: Expectation['shares']): readonly Guess[] =>
  Object.entries(shares)
    .map(([uci, share]) => ({ uci, share }))
    .sort((a, b) => b.share - a.share);

export const trainedText = (trained: Trained) => JSON.stringify(trained);

/** What `trainedText` made, or undefined when it is damaged. */
export function parseTrained(text: string): Trained | undefined {
  const { network, rating, games, accounts } = parseStoredObject(text);
  if (typeof network !== 'string' || !isMaiaRating(rating) || typeof games !== 'number') return;
  if (!Array.isArray(accounts)) return;
  const learned = accounts.flatMap((account: unknown) => {
    const id = parseProfileId(account);
    return id && isObject(account) && typeof account.until === 'number'
      ? [{ ...id, until: account.until }]
      : [];
  });
  // One it can't name may be of someone removed since.
  if (!learned.length || learned.length < accounts.length) return;
  return { network, rating, games, accounts: learned };
}
