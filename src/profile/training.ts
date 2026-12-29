/**
 * What a network learns from a person's games when the learner has it trained
 * on them (src/resources/training.ts): it starts as Maia at their level and
 * goes on to learn their own moves, so it guesses theirs where they have no
 * game, in the place of `habits.ts`.
 *
 * Measured with the first 12 moves of one chess.com player's games, in
 * positions of later games that were new to them: over moves 1 to 8 its
 * likeliest move was theirs 62% of the time after 500 games, 55% after 100 and
 * 52% after 50, and Maia's 47%. 1,000 games gave no more than 500. That was in
 * PyTorch: the app's own code reached 61% after 500.
 */
import { isObject, parseStoredObject } from '@/context/storage';
import type { Expectation } from '@/maia/engine';
import type { LearnedGame, Tuning } from '@/maia/tuning/tune';
import { isMaiaRating, type MaiaRating } from '@/maia/ratings';
import { shuffled } from '@/shuffled';

import type { LikelyMove } from './habits';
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
  /** When the oldest and the newest game it learned from had started, in seconds since 1970: those before and after are new to it. */
  readonly since: number;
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

/** The games of a person's `accounts` that count: their newest, whichever account had them. */
const gamesToLearn = (accounts: Accounts) => gamesOfAll(accounts).slice(0, TRAINING_GAMES);

/**
 * Those of the games to learn (`gamesToLearn`) that `trained` hasn't learned
 * from, newest first: played since, older ones loaded since, and all of an
 * account it knows nothing of.
 */
export function newGames(accounts: Accounts, trained: Trained): readonly ProfileGame[] {
  const learned = new Map(trained.accounts.map((account) => [profileKey(account), account]));
  const isNew = new Set(
    accounts.flatMap((account) => {
      const { since, until } = learned.get(profileKey(account)) ?? { since: 0, until: 0 };
      return account.games.filter(({ at }) => at < since || at > until);
    }),
  );
  return gamesToLearn(accounts).filter((game) => isNew.has(game));
}

/** `accounts` as a network knows them once it learned from `games`, some of theirs. */
const learnedAccounts = (
  accounts: Accounts,
  games: ReadonlySet<ProfileGame>,
): readonly LearnedAccount[] =>
  accounts.map(({ site, name, games: all }) => {
    const learned = all.filter((game) => games.has(game)).map(({ at }) => at);
    // As of one whose games are all older than the others' newest.
    if (!learned.length) return { site, name, since: 0, until: 0 };
    return { site, name, since: Math.min(...learned), until: Math.max(...learned) };
  });

/** What to teach a network, and what is known of it once it has learned that. */
export interface TrainingPlan {
  /** What there is already, whose place it takes. */
  readonly replaces: Trained | undefined;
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
 * there is one already, to tune `trained` further to the rest (`newGames`). With as
 * many new games as it learned from before, or only new ones to learn, it
 * starts over: going on from 100 games to 500 guessed 59% right, where starting over with the 500 guessed 62%.
 */
export function planTraining(
  accounts: Accounts,
  rating: MaiaRating,
  trained?: Trained,
): TrainingPlan {
  const games = gamesToLearn(accounts);
  const learned = learnedAccounts(accounts, new Set(games));
  const fresh = trained ? newGames(accounts, trained) : games;
  if (!trained || fresh.length >= Math.min(trained.games, games.length)) {
    return {
      replaces: trained,
      from: undefined,
      rating,
      tuning: { games: games.map(asLearned), passes: 2, rate: 2e-4 },
      games: games.length,
      accounts: learned,
    };
  }
  const isNew = new Set(fresh);
  const older = shuffled(games.filter((game) => !isNew.has(game)));
  return {
    replaces: trained,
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

/** How likely they are to play each move, the likeliest first, from the `shares` their network gives. */
export const trainedGuesses = (shares: Expectation['shares']): readonly LikelyMove[] =>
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
    if (!id || !isObject(account)) return [];
    const { since, until } = account;
    return typeof since === 'number' && typeof until === 'number' ? [{ ...id, since, until }] : [];
  });
  // One it can't name may be of someone removed since.
  if (!learned.length || learned.length < accounts.length) return;
  return { network, rating, games, accounts: learned };
}
