/**
 * Guesses what a person plays in a position none of their games has, from what
 * they played in positions like it, against what players at their level do.
 *
 * Example: in the positions most like this one, players at their level push
 * the h-pawn once in ten games and they push it six times, so here the push
 * gets a far larger share than Maia at their level gives it.
 *
 * Maia looks once at each position they moved in, and what it makes of it (a
 * reading) stays on the device (src/resources/habits.ts). Two positions are
 * alike when Maia thinks of the same moves in both: their fingerprints point
 * the same way (`Expectation`). The numbers below were measured on these
 * networks with the games of 40 lichess players: in positions of the first 12
 * moves that were new to them, the likeliest move here was theirs 53% of the
 * time, and Maia's alone 49%. The gain is largest early on and nearly gone by
 * move 12.
 */
import { isObject, parseStoredObject } from '@/context/storage';
import { type Color, COLORS } from '@/game/replay';
import { cached, joined, latest } from '@/lesson/cache';
import type { Uci } from '@/lesson/lesson';
import type { Expectation } from '@/maia/maia';
import { FINGERPRINT, FINGERPRINT_VERSION, softmax } from '@/maia/network';
import { isMaiaRating, type MaiaRating, nearestMaia } from '@/maia/ratings';

import { gamesIn, type PlayedMove, playedMoves } from './moves';
import type { PersonGames } from './person';
import { lichessRating, parseProfileId, type ProfileGame, type ProfileId } from './profile';

/**
 * How many of their newest games are read: about 9 positions each, which take
 * a laptop 4 milliseconds a position and the Android app 23 (on a fast PC's
 * emulator; a phone may take longer). 100 games give four fifths of what 200
 * add to Maia; 500 would add little more.
 */
const HABIT_GAMES = process.env.EXPO_OS === 'web' ? 200 : 100;

/** Those of a person's `games` that are read for their habits. */
export const habitGames = (games: readonly ProfileGame[]) => games.slice(0, HABIT_GAMES);

/** How many moves into a game, both sides', a guess is worth its wait: past them hardly any position is like one of theirs. */
export const GUESSED_PLIES = 32;

/** How alike (the cosine of the fingerprints' angle) the closest position must be: with less, the guess is hardly better than Maia's. */
const ALIKE = 0.85;

/** How fast a position counts for less than the closest one: at this much less alike, about a third as much. */
const FALLOFF = 0.03;

/** How many of a person's positions, from 0 to 1, are read before anything is guessed: the first ones, their newest games', tell too little. */
const ENOUGH_READ = 0.5;

/** Added to the games counted and expected, so that a move of one game doesn't outweigh the level. */
const PRIOR = 0.5;

/** How much of what they do everywhere counts, beside what they do in positions like this. */
const EVERYWHERE = 0.25;

/** The smallest share of a move that is likely, for them or for players at their level. */
const LIKELY = 0.1;

/** How many times as likely for them as for their level a move is that their own games make likely. */
const THEIR_OWN = 2;

/** What Maia made of the positions a person moved in. */
export interface Habits {
  /** The level Maia read them at (`habitRating`); undefined before the first. */
  readonly rating: MaiaRating | undefined;
  /** Each position's reading (`readingText`), by its `positionHash`. */
  readonly readings: Readonly<Record<string, string>>;
}

/** The habits in one account's games: each account's are kept apart, as its games are, and go with them. */
export interface AccountHabits extends ProfileId, Habits {}

/**
 * The habits of `person`'s `accounts` as one, the same readings while theirs
 * are (`readPositions`): those at one level, since others don't compare with
 * them. That is the first account's that their games would still be read at
 * (`habitRating`), or else the first there is. An account's level can be out
 * of date, since one without games on the device keeps its own.
 */
export function habitsOfAll(accounts: readonly Habits[], person: PersonGames): Habits {
  const levels = accounts.flatMap(({ rating }) => rating ?? []);
  const rating = levels.find((level) => habitRating(person, level) === level) ?? levels[0];
  const [first = NOTHING_READ, ...rest] = accounts
    .filter((account) => account.rating === rating)
    .map(({ readings }) => readings);
  return {
    rating,
    readings: joined(mergedReadings, first, rest, (all, theirs) => ({ ...all, ...theirs })),
  };
}
const NOTHING_READ: Habits['readings'] = {};
const mergedReadings = new WeakMap<
  Habits['readings'],
  { readonly input: Habits['readings']; readonly value: Habits['readings'] }
>();

/** How likely they are to play a move where none of their games is. */
export interface LikelyMove {
  readonly uci: Uci;
  /** How likely, from 0 to 1. */
  readonly share: number;
}

/** A `LikelyMove` to compare with players at their level. */
export interface Guess extends LikelyMove {
  /** How likely for players at their level, as Maia estimates it. */
  readonly level: number;
  /** What it rests on, where it comes from their habits; a network trained on them (training.ts) can't tell. */
  readonly similar?: SimilarPlay;
}

/** What tells of their habit of a move. */
export interface SimilarPlay {
  /** How often they played it in positions like this one, each counted as much as it is like it: not a whole number. */
  readonly played: number;
  /** How often players at their level would have, in the same positions. */
  readonly expected: number;
}

/** How likely they are to play each move in a position, the likeliest first (none until Maia has answered), and the level they are compared with. */
export interface GuessedMoves {
  readonly guesses: readonly Guess[];
  readonly rating: MaiaRating;
  /** How many of their games the network that guesses learned from; undefined where their habits tell. */
  readonly trainedOn?: number;
}

/** The guesses worth playing for them, or listing: those of a tenth or more, or else the likeliest. */
export const likely = <Move extends LikelyMove>(guessed: readonly Move[]): readonly Move[] =>
  guessed.filter(({ share }, i) => i === 0 || share >= LIKELY);

/** The moves of `shares`, a network's, the likeliest first. */
export const sharesInOrder = (shares: Expectation['shares']): readonly LikelyMove[] =>
  Object.entries(shares)
    .map(([uci, share]) => ({ uci, share }))
    .sort((a, b) => b.share - a.share);

/** Whether players at their level likely play the move of a guess, whatever they do themselves. */
export const likelyAtLevel = ({ level }: Guess) => level >= LIKELY;

/**
 * Whether a guess is of a habit of theirs: likely, much likelier than for their
 * level, and played more in positions like this one, where those tell. A move
 * played less there can still come out likelier, as one they play everywhere.
 */
export const isTheirOwn = ({ share, level, similar }: Guess) =>
  share >= LIKELY && share >= THEIR_OWN * level && (!similar || similar.played > similar.expected);

/** Someone whose rating nobody knows plays as the middle of Maia's levels. */
const UNRATED = 1500;

/**
 * The level Maia reads `person`'s positions at: their middle rating in the
 * games that are read, since the latest jumps between a player's paces. It
 * stays at the one it read at so far (`readAt`) while they are within a step
 * of it, since another level starts all of the reading over.
 */
export function habitRating({ games }: PersonGames, readAt?: MaiaRating): MaiaRating {
  const ratings = habitGames(games).flatMap(({ site, rating }) =>
    rating ? lichessRating(site, rating) : [],
  );
  const rating = ratings.sort((a, b) => a - b).at(ratings.length >> 1);
  const now = nearestMaia(rating ?? UNRATED);
  return readAt !== undefined && Math.abs(readAt - now) <= 100 ? readAt : now;
}

/**
 * A position they moved in, and one of the lines that led there: Maia sees the
 * moves before too, which change little of what it makes of the position.
 */
export interface MovedIn {
  /** Its `positionHash`. */
  readonly position: string;
  readonly side: Color;
  readonly line: readonly Uci[];
}

/**
 * The level whose reading of a position after `plies` moves tells what is
 * like it; undefined where nothing is guessed: before enough of their
 * positions are read (`ENOUGH_READ`), late in a game, and while their games
 * are gone, which may leave what was read of them.
 */
export const guessRating = (
  habits: Habits,
  person: PersonGames,
  plies: number,
): MaiaRating | undefined =>
  plies < GUESSED_PLIES && partRead(person, habits) >= ENOUGH_READ ? habits.rating : undefined;

/** Every position they moved in, in the games that are read, the newest game's first. */
const positionsIn = (games: readonly ProfileGame[]): ReadonlyMap<string, MovedIn> =>
  cached(positions, games, '', () => {
    const found = new Map<string, MovedIn>();
    for (const { side, moves, movedIn } of habitGames(games)) {
      for (const [turn, position] of movedIn.entries()) {
        const line = moves.slice(0, 2 * turn + COLORS.indexOf(side));
        if (!found.has(position)) found.set(position, { position, side, line });
      }
    }
    return found;
  });
const positions = new WeakMap<readonly ProfileGame[], Map<string, ReadonlyMap<string, MovedIn>>>();

/** The readings of `habits` made at the level `rating`: others don't compare with them. */
const readingsAt = (habits: Habits, rating: MaiaRating): Habits['readings'] =>
  habits.rating === rating ? habits.readings : {};

/** `person`'s positions that `habits` lack at the level `rating`. */
export const unread = (
  { games }: PersonGames,
  habits: Habits,
  rating: MaiaRating,
): readonly MovedIn[] => {
  const readings = readingsAt(habits, rating);
  return [...positionsIn(games).values()].filter(({ position }) => !readings[position]);
};

/** How many of `person`'s positions, from 0 to 1, `habits` have at their level: what a guess can go by. */
export function partRead(person: PersonGames, habits: Habits): number {
  const { rating, readings } = habits;
  if (rating === undefined) return 0;
  return latest(partsRead, readings, person.games, () => {
    const all = positionsIn(person.games).size;
    return all && 1 - unread(person, habits, rating).length / all;
  });
}
const partsRead = new WeakMap<
  Habits['readings'],
  { readonly input: readonly ProfileGame[]; readonly value: number }
>();

/** An account's `habits` at the level `rating` with `read` too, less what isn't, or is no longer, in its `games`. */
export function withReadings(
  habits: AccountHabits,
  games: readonly ProfileGame[],
  rating: MaiaRating,
  read: readonly (readonly [position: string, Expectation])[],
): AccountHabits {
  const theirs = positionsIn(games);
  const all = [
    ...Object.entries(readingsAt(habits, rating)),
    ...read.map(([position, expected]) => [position, readingText(expected)] as const),
  ];
  return {
    ...habits,
    rating,
    readings: Object.fromEntries(all.filter(([position]) => theirs.has(position))),
  };
}

/** A position they moved in, as it counts toward a guess. */
interface ReadPosition {
  readonly side: Color;
  /** Its fingerprint, scaled to a vector of length 1. */
  readonly fingerprint: Float32Array;
  readonly shares: readonly (readonly [Uci, number])[];
  readonly played: readonly PlayedMove[];
}

/** How much a position they moved in counts toward a guess in another. */
interface Alike {
  readonly position: ReadPosition;
  /** Whether it is alike enough to be called similar (`ALIKE`): however different, every position counts a little. */
  readonly similar: boolean;
  readonly weight: number;
}

/**
 * The positions `person` moved in as `side`, and how alike each is to the one
 * with `fingerprint`; none when even the closest is too different to tell.
 */
export function positionsLike(
  habits: Habits,
  { games }: PersonGames,
  side: Color,
  fingerprint: Float32Array,
): readonly Alike[] {
  const here = unit(fingerprint);
  const compared = latest(readPositions, habits.readings, games, () => readAll(habits, games))
    .filter((position) => position.side === side)
    .map((position) => ({ position, alike: dot(here, position.fingerprint) }));
  const closest = compared.reduce((most, { alike }) => Math.max(most, alike), -1);
  if (closest < ALIKE) return [];
  return compared.map(({ position, alike }) => ({
    position,
    similar: alike >= ALIKE,
    weight: Math.exp((alike - closest) / FALLOFF),
  }));
}
const readPositions = new WeakMap<
  Habits['readings'],
  { readonly input: readonly ProfileGame[]; readonly value: readonly ReadPosition[] }
>();

const readAll = ({ readings }: Habits, games: readonly ProfileGame[]): readonly ReadPosition[] =>
  [...positionsIn(games).values()].flatMap(({ position, side }) => {
    const reading = readings[position];
    // Always there: `playedMoves` has every position they moved in, `positionsIn` the newest games'.
    const played = playedMoves(games).get(position)!;
    return reading ? [{ side, ...parseReading(reading), played }] : [];
  });

const dot = (a: Float32Array, b: Float32Array) => a.reduce((sum, v, i) => sum + v * b[i], 0);

function unit(vector: Float32Array): Float32Array {
  const length = Math.sqrt(dot(vector, vector));
  return vector.map((v) => v / length);
}

/** The ratings whose estimates together make the level a guess starts from: `rating`'s and a step either side. */
export const levelRatings = (
  rating: MaiaRating,
): readonly [below: MaiaRating, at: MaiaRating, above: MaiaRating] => [
  nearestMaia(rating - 100),
  rating,
  nearestMaia(rating + 100),
];

/**
 * How likely they are to play each move in a position like `alike`'s, the
 * likeliest first: its share at their level (`estimates`, at `levelRatings`),
 * times how much more often than that level they played it, in the positions
 * most like this one and, counting less, in all of them.
 */
export function guesses(
  alike: readonly Alike[],
  estimates: readonly Readonly<Record<Uci, number>>[],
): readonly Guess[] {
  const here = countsIn(alike);
  const everywhere = countsIn(alike.map((each) => ({ ...each, weight: 1 })));
  const similar = countsIn(alike.filter((each) => each.similar));
  // Shares multiply by adding their logarithms. The level is the geometric mean of the estimates.
  const moves = Object.keys(estimates[0]);
  const logOfLevel = moves.map(
    (uci) => estimates.reduce((sum, shares) => sum + Math.log(shares[uci]), 0) / estimates.length,
  );
  const level = softmax(Float32Array.from(logOfLevel));
  const shares = softmax(
    Float32Array.from(
      moves,
      (uci, i) =>
        logOfLevel[i] +
        Math.log(timesOverLevel(here(uci))) +
        EVERYWHERE * Math.log(timesOverLevel(everywhere(uci))),
    ),
  );
  return moves
    .map((uci, i) => ({ uci, share: shares[i], level: level[i], similar: similar(uci) }))
    .sort((a, b) => b.share - a.share);
}

/** How many times as often as their level they played a move. */
const timesOverLevel = ({ played, expected }: SimilarPlay) => (played + PRIOR) / (expected + PRIOR);

/** How often they played each move, and their level would have, in positions as much as each counts. */
function countsIn(alike: readonly Alike[]): (uci: Uci) => SimilarPlay {
  const played = new Map<Uci, number>();
  const expected = new Map<Uci, number>();
  const add = (to: Map<Uci, number>, uci: Uci, times: number) =>
    to.set(uci, (to.get(uci) ?? 0) + times);
  for (const { position, weight } of alike) {
    const games = weight * gamesIn(position.played);
    for (const move of position.played) add(played, move.uci, weight * move.games);
    for (const [uci, share] of position.shares) add(expected, uci, games * share);
  }
  return (uci) => ({ played: played.get(uci) ?? 0, expected: expected.get(uci) ?? 0 });
}

/**
 * The shape `habitsText` writes, and the fingerprints in it. A save in another
 * version reads as nothing, and its positions are read again.
 */
const VERSION = `1.${FINGERPRINT_VERSION}`;

/** `habits` as the text the device keeps. */
export const habitsText = (habits: AccountHabits) =>
  JSON.stringify({ version: VERSION, ...habits });

/** The habits saved as `text` (`habitsText`). */
export function parseHabits(text: string): AccountHabits | undefined {
  const { version, rating, readings, ...saved } = parseStoredObject(text);
  const id = parseProfileId(saved);
  if (version !== VERSION || !id || !isMaiaRating(rating) || !isObject(readings)) return undefined;
  // A reading without a move after its fingerprint is damaged, and so is a fingerprint all 0.
  const whole = Object.entries(readings).filter(
    (reading): reading is [string, string] =>
      typeof reading[1] === 'string' &&
      reading[1].length > FINGERPRINT &&
      !reading[1].startsWith(NOWHERE),
  );
  return { ...id, rating, readings: Object.fromEntries(whole) };
}

/** The largest number of a kept fingerprint: with 63 steps each takes one character, and the guesses stay as good. */
const LARGEST = 31;

/** The character code of a kept fingerprint's 0, which puts all of them among those JSON keeps as they are, but for the backslash. */
const ZERO = 66;

/** A kept fingerprint all 0, which no position has. */
const NOWHERE = String.fromCharCode(ZERO).repeat(FINGERPRINT);

/**
 * What Maia made of a position, in about 100 characters: the fingerprint, a
 * character a number, then each move above half a percent with its share in
 * percent, like `e7e5 55 c7c5 20`.
 */
function readingText({ fingerprint, shares }: Expectation): string {
  const largest = fingerprint.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  const marks = Array.from(fingerprint, (v) =>
    String.fromCharCode(ZERO + Math.round((v / largest) * LARGEST)),
  );
  const moves = Object.entries(shares).flatMap(([uci, share]) => {
    const percent = Math.round(share * 100);
    return percent ? [`${uci} ${percent}`] : [];
  });
  return marks.join('') + moves.join(' ');
}

function parseReading(text: string): Pick<ReadPosition, 'fingerprint' | 'shares'> {
  const fingerprint = Float32Array.from(
    { length: FINGERPRINT },
    (_, i) => text.charCodeAt(i) - ZERO,
  );
  const moves = text.slice(FINGERPRINT).matchAll(/(\S+) (\d+)/g);
  const shares = Array.from(moves, ([, uci, percent]) => [uci, Number(percent) / 100] as const);
  return { fingerprint: unit(fingerprint), shares };
}
