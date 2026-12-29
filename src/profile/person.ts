/**
 * A person as the app plays them: one account on lichess or chess.com, or
 * several that are the same person's, whose games count as one list. Each
 * account's games are kept and loaded apart (`profile.ts`, `load.ts`).
 */
import { isObject } from '@/context/storage';
import { GAME_SITES, type GameSite } from '@/game/origin';
import { groupBy } from '@/group';
import { joined } from '@/lesson/cache';

import {
  hasWanted,
  idOf,
  parseProfileId,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  profileKey,
} from './profile';

/** Who a person is: the account they were added by, which names them, and any others of theirs. */
export interface PersonId extends ProfileId {
  readonly also?: readonly ProfileId[];
}

/** A person's games from every account of theirs. An account's own (`ProfileGames`) are a person's with one. */
export interface PersonGames extends PersonId {
  /** Newest first. */
  readonly games: readonly ProfileGame[];
  /** Whether they have no older game anywhere. */
  readonly complete: boolean;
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

/** The sites a person has an account on, each once. */
export const sitesOf = (person: PersonId): readonly GameSite[] => [
  ...new Set(accountsOf(person).map(({ site }) => site)),
];

/** The sites a person has no account on, where they can get another. */
export const sitesWithout = (person: PersonId): readonly GameSite[] =>
  GAME_SITES.filter((site) => !sitesOf(person).includes(site));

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
