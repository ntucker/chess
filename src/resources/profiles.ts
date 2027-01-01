import { type Controller, useController, useDLE, useQuery } from '@data-client/react';
import { Endpoint, Entity, Invalidate, Query } from '@data-client/rest';
import { useEffect, useEffectEvent } from 'react';

import { clearStorage, readStorage, storedKeys, writeStorage } from '@/context/storage';
import { type Ask, askGames, askKey, nextAsk, withPage } from '@/profile/load';
import {
  accountsOf,
  gamesOfAll,
  type PersonChoice,
  type PersonGames,
  type PersonId,
  personKey,
  playedPerson,
} from '@/profile/person';
import {
  GAMES_STEP,
  idOf,
  type LoadedSpan,
  MOST_GAMES,
  newProfile,
  OPENINGS_ONLY,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  PRETRAINED,
  profileKey,
  PROFILES,
  profileStorageKey,
  profileText,
  type SiteAccount,
  withoutGames,
} from '@/profile/profile';
import { RETRY_AFTER_MS } from '@/sites/answer';
import { inTurn } from '@/sites/turn';

import { forgetHabits, habitsRemoved, ProfileHabits } from './habits';
import { KeptEntity } from './keptEntity';
import {
  forgetPlayer,
  getSavedPlayer,
  playerKey,
  playerProfile,
  PLAYERS,
  savedPlayers,
} from './savedPlayers';
import { changingProfiles, savedProfile, savedUnder } from './savedProfile';
import { StorageSync } from './storageSync';
import { forgetTrainingsOn, getTraining } from './training';
import { stopTrainingOn } from './trainingRun';

/** When the app opened: each visit looks once for a person's newer games (`nextAsk`). */
const OPENED = Date.now();

/** An account's games on the device (src/profile/profile.ts). */
export class Profile extends KeptEntity implements ProfileGames {
  readonly site: ProfileId['site'] = 'lichess';
  readonly name: string = '';
  readonly games: readonly ProfileGame[] = [];
  readonly loaded: LoadedSpan | undefined = undefined;
  readonly complete: boolean = false;
  readonly wanted: number = 0;
  readonly checked: number = 0;

  pk() {
    return profileKey(this);
  }

  /**
   * What answers last is what the device has now, though its request may have
   * started first: a page takes seconds, and an account joined meanwhile reads
   * the games without it.
   */
  static shouldReorder() {
    return false;
  }

  static key = 'Profile';
}

/** A person, with the games of each of their accounts (src/profile/person.ts). Who is played is a setting. */
export class PersonProfile extends Entity implements PersonGames {
  readonly site: ProfileId['site'] = 'lichess';
  readonly name: string = '';
  readonly also: readonly ProfileId[] = [];
  /** In `accountsOf`'s order. */
  readonly accounts: readonly Profile[] = [];

  get games() {
    return gamesOfAll(this.accounts);
  }

  get complete() {
    return this.accounts.length > 0 && this.accounts.every(({ complete }) => complete);
  }

  pk() {
    return personKey(this);
  }

  static key = 'PersonProfile';
  static schema = { accounts: [Profile] };
}

/**
 * Keeps on the device what `change` makes of `id`'s games there now, and
 * answers with it: nobody, when they are not kept and it adds nobody.
 */
const update = (
  id: ProfileId,
  change: (now: ProfileGames | undefined) => ProfileGames | undefined,
) =>
  changingProfiles(() => {
    const now = savedProfile(id);
    const next = change(now);
    if (next && next !== now) keep(id, profileText(next));
    return next;
  });

/**
 * How much of the 5 million characters the web gives the app everyone's games
 * may take together: the rest is for the settings, progress and saved set-ups.
 */
export const ROOM_FOR_GAMES = 4_000_000;

/**
 * Saves `id`'s games as `text`, in the place of the games of whoever was
 * played longest ago when there is no room for both. They stay, with no games,
 * so as many load again when they are next played or asked for.
 */
function keep(id: ProfileId, text: string) {
  const others = storedKeys(PROFILES)
    .filter((key) => key !== profileStorageKey(id))
    .map((key) => ({ key, size: readStorage(key)?.length ?? 0 }));
  let over = others.reduce((sum, { size }) => sum + size, text.length) - ROOM_FOR_GAMES;
  if (over > 0) {
    // Each visit checks for the newer games of whoever is played (`nextAsk`). A
    // save that no longer reads, or of an earlier version, goes first; one
    // without games is left, since emptying it would free nothing.
    const oldestFirst = others
      .map(({ key, size }) => {
        const saved = savedUnder(key);
        const emptied = saved && profileText(withoutGames(saved));
        return { key, emptied, freed: size - (emptied?.length ?? 0), checked: saved?.checked ?? 0 };
      })
      .filter(({ freed }) => freed > 0)
      .sort((a, b) => a.checked - b.checked);
    for (const { key, emptied, freed } of oldestFirst) {
      if (over <= 0) break;
      over -= freed;
      if (emptied) writeStorage(key, emptied);
      else clearStorage(key);
    }
  }
  writeStorage(profileStorageKey(id), text);
}

/**
 * Has everyone whose openings an earlier version of the app kept load as many games again, whole.
 * An earlier version open in another tab then loads no more of theirs (`stopped`).
 */
function forgetOpeningsOnly() {
  for (const before of storedKeys(OPENINGS_ONLY)) {
    const wanting = savedUnder(before);
    clearStorage(before);
    const key = PROFILES + before.slice(OPENINGS_ONLY.length);
    // Kept already where a tab of the earlier version saved them after this one took them over.
    if (wanting && !readStorage(key)) writeStorage(key, profileText(wanting));
  }
}

/** Every account with games on the device, or that wants some, and every player downloaded already trained, whether or not anything still names them. */
export const savedAccounts = (): readonly ProfileId[] => [
  ...storedKeys(PROFILES).map(accountUnder),
  ...savedPlayers(),
];

/** The account whose games are kept under `key`, its name in lower case (`profileKey`). */
function accountUnder(key: string): ProfileId {
  const [site, name] = key.slice(PROFILES.length).split('/') as [ProfileId['site'], string];
  return { site, name };
}

/**
 * `id` with its games on the device: none at first, which starts keeping
 * them, until `useProfileLoading` brings some.
 */
export const getProfile = new Endpoint(
  async (id: ProfileId) => savedProfile(id) ?? update(id, (now) => now ?? newProfile(id)),
  { schema: Profile, name: 'getProfile', dataExpiryLength: Infinity },
);

/**
 * A person with every account's games on the device, as `getProfile` has them.
 *
 * ```ts
 * const ned = { site: 'lichess', name: 'Ned', also: [{ site: 'chess.com', name: 'ned_k' }] };
 * useDLE(getPerson, ned).data?.games; // both accounts', newest first
 * ```
 */
export const getPerson = new Endpoint(
  async ({ site, name, also }: PersonId) => {
    if (site === PRETRAINED) {
      return { site, name, also, accounts: [await playerProfile({ site, name })] };
    }
    const ids = accountsOf({ site, name, also });
    let accounts = ids.map((id) => savedProfile(id));
    const missing = ids.filter((_, i) => !accounts[i]);
    if (missing.length) {
      await Promise.all(missing.map((id) => getProfile(id)));
      // Read together again: while one waited its turn, the others may have
      // got more games, here or in another tab, or been removed.
      accounts = ids.map((id) => savedProfile(id) ?? newProfile(id));
    }
    return { site, name, also, accounts };
  },
  {
    schema: PersonProfile,
    name: 'getPerson',
    key: (person: PersonId) => `getPerson ${personKey(person)}`,
    dataExpiryLength: Infinity,
  },
);

/** Takes `id`'s games off the device, and what was made of them. */
const forgetProfile = new Endpoint(
  async (id: ProfileId) => {
    await changingProfiles(async () => {
      if (id.site === PRETRAINED) return forgetPlayer(id);
      clearStorage(profileStorageKey(id));
      forgetHabits(id);
      stopTrainingOn(id);
      await forgetTrainingsOn([id]);
    });
    return { profile: id, habits: id, person: id };
  },
  {
    schema: {
      profile: new Invalidate(Profile),
      habits: new Invalidate(ProfileHabits),
      // Asked for again where the account comes back without `takeInProfile`, as by signing in.
      person: new Invalidate(PersonProfile),
    },
    sideEffect: true,
    name: 'forgetProfile',
    // So that their games are asked for again however long after: the store forgets that an entity
    // was invalidated once this passes, and takes a kept answer without its entity for an empty one.
    dataExpiryLength: Infinity,
  },
);

/** Forgets an account (`forgetProfile`), and that anything was trained on it, whoever it is an account of. */
export async function forgetAccount(ctrl: Controller, id: ProfileId) {
  await ctrl.fetch(forgetProfile, id);
  await ctrl.expireAll(getTraining);
  await ctrl.expireAll(getSavedPlayer);
}

/**
 * Asks for `GAMES_STEP` more of `id`'s older games, up to `MOST_GAMES`, which
 * `useProfileLoading` then brings. Where another tab took their games off the
 * device, this one can still show them, and they load again from the newest.
 */
export const wantMoreGames = new Endpoint(
  async (id: ProfileId) =>
    listOf(
      await update(
        id,
        // Counted on from what was wanted where their games made room (`withoutGames`), since this tab may still show them.
        (now = newProfile(id)) => ({
          ...now,
          wanted: Math.min(Math.max(now.games.length, now.wanted) + GAMES_STEP, MOST_GAMES),
        }),
      ),
    ),
  { schema: [Profile], sideEffect: true, name: 'wantMoreGames' },
);

/**
 * Takes in the games another tab loads, so each tab plays from all of them
 * (`StorageSync`). An account it removes loses its habits here too, and loads
 * no more (`stopped`). The settings, which tabs share too, no longer name it; one
 * the learner is still signed in to stays on show here until it is asked for
 * again (`wantMoreGames`).
 */
export class ProfilesSync extends StorageSync {
  constructor() {
    // Before anything reads them.
    forgetOpeningsOnly();
    super(PROFILES, (controller, key, removed) => {
      const account = accountUnder(key);
      // First, since the account may have been added again since.
      if (removed) habitsRemoved(controller, profileKey(account));
      const profile = savedUnder(key) ?? (removed ? stopped(controller, account) : undefined);
      if (profile) controller.setResponse(getProfile, idOf(profile), profile);
    });
  }
}

/** What this tab has of `account`, missing nothing: a page of it would have nowhere to be saved. */
function stopped(ctrl: Controller, account: ProfileId): ProfileGames | undefined {
  const shown = ctrl.get(Profile, account, ctrl.getState());
  return shown && { ...shown, wanted: shown.games.length, checked: Date.now() };
}

/** A page of an account's games to ask its site for. */
interface ProfilePage extends SiteAccount {
  readonly ask: Ask;
}

/**
 * A page of an account's games, from its site, saved with the others as it
 * comes; it answers with none where the account is no longer kept. Two tabs
 * take turns, and one whose page the other has brought by then asks for nothing.
 */
const loadProfilePage = new Endpoint(
  ({ ask, ...id }: ProfilePage) =>
    inTurn(profileStorageKey(id), async () => {
      const before = savedProfile(id);
      if (!isNext(before, ask)) return listOf(before);
      const page = await askGames(id, ask);
      // They may have been forgotten meanwhile, or added again.
      return listOf(
        await update(id, (now) => (isNext(now, ask) ? withPage(now, ask, page, Date.now()) : now)),
      );
    }),
  {
    // In a list, since for a lone Profile the store would answer with the one it
    // holds, which these arguments name, and never ask for the page.
    schema: [Profile],
    name: 'loadProfilePage',
    key: ({ ask, ...id }: ProfilePage) => `loadProfilePage ${profileKey(id)} ${askKey(ask)}`,
    // What it answers is in the profile, so a page asked for again (the person
    // was forgotten and added again) is asked of the site.
    dataExpiryLength: 1000,
    // Showing the person again asks nothing sooner than the retry.
    errorExpiryLength: RETRY_AFTER_MS,
  },
);

/** Whether `ask` is still for the page `profile` is missing next. */
function isNext(profile: ProfileGames | undefined, ask: Ask): profile is ProfileGames {
  const next = profile && nextAsk(profile, OPENED);
  return !!next && askKey(next) === askKey(ask);
}

const listOf = (profile: ProfileGames | undefined) => (profile ? [profile] : []);

/**
 * Has the store ask again for all it holds of `id`, just added to the people:
 * its games and habits may be from before it was removed, here or in another
 * tab, and the pages loaded then wouldn't be asked for again so soon.
 */
export const takeInProfile = (ctrl: Controller, id: ProfileId) => takeIn(ctrl, profileKey(id));

const takeIn = (ctrl: Controller, account: string) =>
  // The keys of a person's games, habits, training and pages name each account (`profileKey`) between spaces.
  ctrl.expireAll({ testKey: (key) => key.split(' ').includes(account) });

/** Takes in the players another tab downloads, already trained, or removes. */
export class PlayersSync extends StorageSync {
  constructor() {
    super(PLAYERS, (controller, key) => void takeIn(controller, playerKey(key)));
  }
}

/** `id` with their games on the device; undefined until the device answers for every account of theirs. */
export function usePerson(id: PersonId | undefined): PersonProfile | undefined {
  const person = useDLE(getPerson, id ?? null).data;
  return person && hasAccounts(person) ? person : undefined;
}

/** Whether every account of `person` is there: one forgotten since is gone from the list. */
const hasAccounts = (person: PersonProfile) => person.accounts.length === accountsOf(person).length;

const queryPlayed = new Query({ person: PersonProfile }, ({ person }, { speed }: PersonChoice) =>
  person && hasAccounts(person) ? playedPerson(person, speed) : undefined,
);

/** Whom the learner plays, by the games of theirs that count (`PlayedPerson`); undefined as `usePerson` is. */
export function usePlayedPerson(choice: PersonChoice | undefined) {
  useDLE(getPerson, choice ?? null);
  return useQuery(queryPlayed, ...(choice ? [choice] : [null]));
}

/**
 * Loads the pages `profile` is missing (`nextAsk`), one after the other for as
 * long as it is mounted, and says whether one is on its way, or why it failed.
 * `retry` asks again for the page that failed.
 */
export function useProfileLoading(profile: Profile | undefined) {
  const ctrl = useController();
  const ask = profile && nextAsk(profile, OPENED);
  // Nothing is missing of one downloaded already trained (`pretrainedProfile`): this tells the types.
  const site = profile?.site === PRETRAINED ? undefined : profile?.site;
  const page = ask && site && { site, name: profile.name, ask };
  const { data, error } = useDLE(loadProfilePage, page ?? null);
  const load = async () => {
    if (page) await ctrl.fetch(loadProfilePage, page).catch(() => {});
  };
  // An answer brings the next page with it, so one for a page still missing is from before the
  // account was forgotten and kept again, and the store would not ask while it is fresh. By its
  // key, as the page after it may have such an answer too.
  const outdated = page && data && !error ? loadProfilePage.key(page) : undefined;
  const loadAgain = useEffectEvent(load);
  useEffect(() => {
    if (outdated) void loadAgain();
  }, [outdated]);
  return {
    // Not `useDLE`'s, false for a page asked for again once the person was removed and added again.
    loading: !!page && !error,
    error,
    retry: load,
  };
}

/** Whether games of any account of `person`'s are on their way (`useProfileLoading`). */
export function usePersonLoading(person: PersonProfile | undefined) {
  // They have one a site at most (`sitesWithout`).
  const first = useProfileLoading(person?.accounts[0]);
  const second = useProfileLoading(person?.accounts[1]);
  return first.loading || second.loading;
}
