/**
 * What a network learns from a person's games when the learner has it trained
 * on them (src/resources/training.ts): it starts as Maia at their level and
 * goes on to learn their own moves, so it guesses theirs where they have no
 * game, in the place of `habits.ts`.
 *
 * Measured on 7 chess.com players no choice here was made with, in positions
 * of their next 250 games, moves 1 to 12, that none of their 4,000 games
 * before had: its likeliest move was theirs 58.3% of the time after 500 games,
 * 59.7% after 2,000 and 59.8% after 4,000, and Maia's 55.1%. On 12 others:
 * - learning the games in order, the newest last, guessed worse than in a
 *   random order, and counting them less the older they are no better;
 * - learning 500 games four times made it too sure of itself.
 *
 * Those learned only the first 12 moves of each game. Whole games, measured on 4 more players with
 * 500 or 2,000 games each, in 25,127 positions of their next 200: its likeliest move was theirs as
 * often in moves 1 to 12 (53.9%), 51.6% against 50.0% in moves 13 to 16, and 49.9% against 48.3%
 * past those, where Maia's was 49.5%. It takes two to four times as long.
 *
 * On 20 players, a second time over the newest 500 guessed a little better than
 * one over 500 older ones.
 */
import { isObject, parseStoredObject } from '@/context/storage';
import type { LearnedGame, Tuning } from '@/maia/tuning/tune';
import { isMaiaRating, type MaiaRating } from '@/maia/ratings';

import { GUESSED_PLIES } from './habits';
import { gamesOfAll } from './person';
import {
  parseProfileId,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  profileKey,
} from './profile';

/** How many of a person's newest games are learned twice: what they play now counts more than what they played before. */
const LEARNED_TWICE = 500;

/** With fewer games than this a network learns too little to be worth the wait. */
export const FEWEST_GAMES = 50;

/**
 * The way networks are trained now. Raise it when training on the same games
 * would guess better, which offers whoever was trained before to train again.
 * Version 1 learned at most the newest 500 games, and version 2 only the openings of all.
 */
export const TRAINING_VERSION = 3;

/** The first way that learned whole games (`pastGuesses`). */
const WHOLE_GAMES = 3;

/**
 * Whether a person's moves are no longer guessed after `plies` moves: late in a game, unless
 * `trained`, the network that guesses, if one is, learned from whole games.
 */
export const pastGuesses = (plies: number, trained: Pick<Trained, 'version'> | undefined) =>
  plies >= GUESSED_PLIES && !(trained && trained.version >= WHOLE_GAMES);

/** An account whose games a network learned from. */
interface LearnedAccount extends ProfileId {
  /** When the oldest and the newest game it learned from had started, in seconds since 1970: those before and after are new to it. */
  readonly since: number;
  readonly until: number;
}

/** A network trained on a person, as the device keeps it. */
export interface Trained {
  /** Names the file its weights are in, which never change: training anew makes another. */
  readonly network: string;
  /** The way it was trained (`TRAINING_VERSION`). */
  readonly version: number;
  /** The level it started at. */
  readonly rating: MaiaRating;
  /** How many games it learned from. */
  readonly games: number;
  readonly accounts: readonly LearnedAccount[];
}

type Accounts = readonly ProfileGames[];

/** What a network knows of an account it learned no game of: all of its are new. */
const NOTHING_LEARNED = { since: 0, until: 0 };

/**
 * How many of a person's games `trained` hasn't learned from: played since,
 * older ones loaded since, and all of an account it knows nothing of. Undefined
 * for one trained another way than now, to which they all have more to teach.
 */
export function countNewGames(accounts: Accounts, trained: Trained): number | undefined {
  if (trained.version !== TRAINING_VERSION) return undefined;
  const learned = new Map(trained.accounts.map((account) => [profileKey(account), account]));
  return accounts
    .map((account) => {
      const { since, until } = learned.get(profileKey(account)) ?? NOTHING_LEARNED;
      return account.games.filter(({ at }) => at < since || at > until).length;
    })
    .reduce((sum, count) => sum + count, 0);
}

/** An account as a network knows it once it learned from all its games. */
const learnedAccount = ({ site, name, games }: ProfileGames): LearnedAccount => {
  if (!games.length) return { site, name, ...NOTHING_LEARNED };
  const starts = games.map(({ at }) => at);
  return { site, name, since: Math.min(...starts), until: Math.max(...starts) };
};

/** What to teach a network, and what is known of it once it has learned that. */
export interface TrainingPlan {
  /** What there is already, whose place it takes. */
  readonly replaces: Trained | undefined;
  /** The Maia it starts from. */
  readonly rating: MaiaRating;
  readonly tuning: Tuning;
  /** How many games it will have learned from. */
  readonly games: number;
  readonly accounts: readonly LearnedAccount[];
}

/**
 * The plan to train on all the games of a person's `accounts` from Maia at
 * `rating`, in the place of `replaces`, what there is already. It never goes on
 * from that: five times 20 new games made the guesses worse than none did.
 */
export function planTraining(
  accounts: Accounts,
  rating: MaiaRating,
  replaces?: Trained,
): TrainingPlan {
  const games = gamesOfAll(accounts);
  const learned = games.map(asLearned);
  return {
    replaces,
    rating,
    tuning: { games: [...learned, ...learned.slice(0, LEARNED_TWICE)] },
    games: games.length,
    accounts: accounts.map(learnedAccount),
  };
}

/** Only what is learned from: the rest would cross to the web view as text. */
const asLearned = ({ side, moves, later }: ProfileGame): LearnedGame => ({
  side,
  moves: [...moves, ...later],
});

export const trainedText = (trained: Trained) => JSON.stringify(trained);

/** What `trainedText` made, or undefined when it is damaged. */
export function parseTrained(text: string): Trained | undefined {
  const { network, version = 1, rating, games, accounts } = parseStoredObject(text);
  if (typeof network !== 'string' || !isMaiaRating(rating)) return;
  if (typeof version !== 'number' || typeof games !== 'number') return;
  if (!Array.isArray(accounts)) return;
  const learned = accounts.flatMap((account: unknown) => {
    const id = parseProfileId(account);
    if (!id || !isObject(account)) return [];
    const { since, until } = account;
    return typeof since === 'number' && typeof until === 'number' ? [{ ...id, since, until }] : [];
  });
  // One it can't name may be of someone removed since.
  if (!learned.length || learned.length < accounts.length) return;
  return { network, version, rating, games, accounts: learned };
}
