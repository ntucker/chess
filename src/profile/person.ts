/**
 * A person as the app plays them: one account on lichess or chess.com, or
 * several that are the same person's, whose games count as one list. Each
 * account's games are kept and loaded apart (`profile.ts`, `load.ts`).
 */
import { isObject, oneOf } from '@/context/storage';
import { GAME_SITES, type GameSite } from '@/game/origin';
import { groupBy } from '@/group';
import type { Speed } from '@/import/game';
import { cached, joined } from '@/lesson/cache';

import {
  hasWanted,
  idOf,
  parseProfileId,
  PRETRAINED,
  PROFILE_SPEEDS,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  profileKey,
} from './profile';

/** Who a person is: the account they were added by, which names them, and any others of theirs. */
export interface PersonId extends ProfileId {
  readonly also?: readonly ProfileId[];
}

/** A person to play, and which of their games count: those at one pace, or all of them. */
export interface PersonChoice extends PersonId {
  /** One of `PROFILE_SPEEDS`; all of them without. */
  readonly speed?: Speed;
}

/** What texts call a person, and the games of theirs that count (`gameNoun`). */
export type NamedPerson = Pick<PersonChoice, 'name' | 'speed'>;

/** The games of a person that count, from every account of theirs. An account's own (`ProfileGames`) are a person's with one. */
export interface PersonGames extends PersonChoice {
  /** Newest first. */
  readonly games: readonly ProfileGame[];
  /** Whether they have no older game anywhere, at any pace. */
  readonly complete: boolean;
}

/** A person as they are played. */
export interface PlayedPerson extends PersonGames {
  /**
   * With all of their games, which guesses at their moves learn from whatever
   * counts: in the positions a person has at two paces, their games at both
   * tell the next move as well as those at its own pace alone.
   */
  readonly whole: PersonGames;
}

/** Every account of a person, the one that names them first. */
export const accountsOf = (person: PersonId): readonly ProfileId[] => [
  idOf(person),
  ...(person.also ?? []),
];

/** Whether `account` is one of a person's. */
export const hasAccount = (account: ProfileId) => (person: PersonId) =>
  accountsOf(person).some((id) => profileKey(id) === profileKey(account));

/** A person without `account`, named by the next one where it named them; undefined when they have no other. */
export function withoutAccount(person: PersonId, account: ProfileId): PersonId | undefined {
  const left = accountsOf(person).filter((id) => profileKey(id) !== profileKey(account));
  const [first, ...also] = left;
  return first && (also.length ? { ...first, also } : first);
}

/** Names a person with their accounts: another once one is joined or split off. */
export const personKey = (person: PersonId) => accountsOf(person).map(profileKey).join(' ');

/** Names a person with the games that count (`personKey`): another at another pace. */
export const choiceKey = (choice: PersonChoice) =>
  [personKey(choice), choice.speed].filter(Boolean).join(' ');

/** `whole` as they are played by their games at `speed` alone, or by all of them. */
export const playedPerson = (whole: PersonGames, speed?: Speed): PlayedPerson => ({
  site: whole.site,
  name: whole.name,
  also: whole.also,
  complete: whole.complete,
  speed,
  games: gamesAt(whole.games, speed),
  whole,
});

/** Those of `games` at `speed`, or all: the same list each time, since what is counted from it is kept by it (`playedMoves`). */
export const gamesAt = (games: readonly ProfileGame[], speed?: Speed): readonly ProfileGame[] =>
  speed ? cached(atSpeed, games, speed, () => games.filter((game) => game.speed === speed)) : games;
const atSpeed = new WeakMap<readonly ProfileGame[], Map<string, readonly ProfileGame[]>>();

/** What each of the games that count is: "rapid game", or "game" when all of them do. */
export const gameNoun = ({ speed }: Pick<PersonChoice, 'speed'>) =>
  speed ? `${speed} game` : 'game';

/** How many of `games` are at each pace there is one at: "100 blitz", "30 rapid". */
export const pacesOf = (games: readonly ProfileGame[]) =>
  PROFILE_SPEEDS.flatMap((speed) => {
    const count = gamesAt(games, speed).length;
    return count ? [`${count} ${speed}`] : [];
  });

/** Whether as many games as wanted are loaded from each of a person's `accounts`. */
export const hasAllWanted = (accounts: readonly ProfileGames[]) =>
  accounts.length > 0 && accounts.every(hasWanted);

/** How much of the games wanted is loaded, from 0 to 1, each of a person's `accounts` counting as much. */
export const loadedShare = (accounts: readonly ProfileGames[]) =>
  accounts.reduce(
    (sum, account) => sum + (hasWanted(account) ? 1 : account.games.length / account.wanted),
    0,
  ) / Math.max(accounts.length, 1);

/**
 * The games of `accounts` as one list, newest first: the same list while
 * theirs are, since what is counted from it is kept by it (`playedMoves`).
 */
export function gamesOfAll(accounts: readonly ProfileGames[]): readonly ProfileGame[] {
  const [first, ...rest] = accounts.map(({ games }) => games);
  if (!first) return [];
  return joined(merged, first, rest, (all, games) =>
    [...all, ...games].sort((a, b) => b.at - a.at),
  );
}
const merged = new WeakMap<
  readonly ProfileGame[],
  { readonly input: readonly ProfileGame[]; readonly value: readonly ProfileGame[] }
>();

/** The sites a person has an account on, each once: none for one downloaded already trained. */
export const sitesOf = (person: PersonId): readonly GameSite[] => [
  ...new Set(accountsOf(person).flatMap(({ site }) => (site === PRETRAINED ? [] : site))),
];

/** The sites a person has no account on, where they can get another: none for one downloaded already trained. */
export const sitesWithout = (person: PersonId): readonly GameSite[] =>
  person.site === PRETRAINED ? [] : GAME_SITES.filter((site) => !sitesOf(person).includes(site));

/** `accounts`, each once: the games of one that repeats would count twice. */
const eachOnce = (accounts: readonly ProfileId[]) =>
  [...groupBy(accounts, profileKey).values()].map(([first]) => first);

/** A person as saved, without any other account that is damaged or repeats. */
export function parsePersonId(saved: unknown): PersonId | undefined {
  const id = parseProfileId(saved);
  if (!id || !isObject(saved) || !Array.isArray(saved.also)) return id;
  const others = saved.also.flatMap((other: unknown) => parseProfileId(other) ?? []);
  const [, ...also] = eachOnce([id, ...others]);
  return also.length ? { ...id, also } : id;
}

/** Whether `saved` is a person as saved, none of their accounts damaged or repeating. */
export function isPersonId(saved: unknown): saved is PersonId {
  const id = parsePersonId(saved);
  if (!id || !isObject(saved)) return false;
  return (
    saved.also === undefined ||
    (Array.isArray(saved.also) && saved.also.length === (id.also ?? []).length)
  );
}

/** Whether `saved` is a person as saved (`isPersonId`), with a pace whose games count or none. */
export const isPersonChoice = (saved: unknown): saved is PersonChoice =>
  isPersonId(saved) &&
  (!('speed' in saved) || saved.speed === undefined || !!oneOf(PROFILE_SPEEDS, saved.speed));
