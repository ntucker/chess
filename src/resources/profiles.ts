import { useController, useDLE } from '@data-client/react';
import { Endpoint, Entity, Invalidate } from '@data-client/rest';

import { clearStorage, readStorage, storageKey, storedKeys, writeStorage } from '@/context/storage';
import { type Ask, askGames, askKey, nextAsk, withPage } from '@/profile/load';
import {
  GAMES_STEP,
  type LoadedSpan,
  MOST_GAMES,
  newProfile,
  parseProfile,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  profileKey,
  profileText,
} from '@/profile/profile';
import { RETRY_AFTER_MS } from '@/sites/answer';
import { inTurn } from '@/sites/turn';

import { StorageSync } from './storageSync';

/** What each person's games are kept under. */
const PROFILES = storageKey('profile/');

/** Where a person's games are kept (`profileText`): a page of one's leaves the others' alone. */
const keyOf = (id: ProfileId) => `${PROFILES}${profileKey(id)}`;

/** When the app opened: each visit looks once for a person's newer games (`nextAsk`). */
const OPENED = Date.now();

/** A person's games on the device (src/profile/profile.ts). Who is played is a setting. */
export class Profile extends Entity implements ProfileGames {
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

  static key = 'Profile';
}

/** The games kept under `key` now, which another tab may have changed. */
const savedUnder = (key: string) => parseProfile(readStorage(key) ?? '');

const saved = (id: ProfileId) => savedUnder(keyOf(id));

/**
 * Keeps on the device what `change` makes of `id`'s games there now, and
 * answers with it: nobody, when they are not kept and it adds nobody. One
 * change at a time in all tabs, so none writes over another's, or brings back
 * a person another removes.
 */
const update = (
  id: ProfileId,
  change: (now: ProfileGames | undefined) => ProfileGames | undefined,
) =>
  changing(() => {
    const now = saved(id);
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
    .filter((key) => key !== keyOf(id))
    .map((key) => ({ key, size: readStorage(key)?.length ?? 0 }));
  let over = others.reduce((sum, { size }) => sum + size, text.length) - ROOM_FOR_GAMES;
  if (over > 0) {
    // Each visit checks for the newer games of whoever is played (`nextAsk`). A
    // save that no longer reads goes first; a person never checked has no games
    // yet, so emptying theirs would free nothing.
    const oldestFirst = others
      .map((other) => ({ ...other, person: savedUnder(other.key) }))
      .filter(({ person }) => person?.checked !== 0)
      .sort((a, b) => (a.person?.checked ?? 0) - (b.person?.checked ?? 0));
    for (const { key, size, person } of oldestFirst) {
      if (over <= 0) break;
      const emptied = person && profileText(withoutGames(person));
      over -= size - (emptied?.length ?? 0);
      if (emptied) writeStorage(key, emptied);
      else clearStorage(key);
    }
  }
  writeStorage(keyOf(id), text);
}

/** `person` with none of their games, wanting as many again: a page can bring more than were wanted. */
const withoutGames = (person: ProfileGames): ProfileGames => ({
  ...newProfile(person),
  wanted: Math.max(person.wanted, person.games.length),
});

/** `work` on what is saved, for everyone in one turn, since one person's games may take another's place. */
const changing = <T>(work: () => T) => inTurn(`${PROFILES} change`, async () => work());

/**
 * `id` with their games on the device: none at first, which starts keeping
 * them, until `useProfileLoading` brings some.
 *
 * ```ts
 * const profile = useDLE(getProfile, { site: 'lichess', name: 'erik' }).data;
 * ```
 */
export const getProfile = new Endpoint(
  async (id: ProfileId) => saved(id) ?? update(id, (now) => now ?? newProfile(id)),
  { schema: Profile, name: 'getProfile', dataExpiryLength: Infinity },
);

/** Takes `id`'s games off the device. */
export const forgetProfile = new Endpoint(
  async (id: ProfileId) => {
    await changing(() => clearStorage(keyOf(id)));
    return id;
  },
  { schema: new Invalidate(Profile), sideEffect: true, name: 'forgetProfile' },
);

/**
 * Asks for `GAMES_STEP` more of `id`'s older games, up to `MOST_GAMES`, which
 * `useProfileLoading` then brings; for nothing once `id` is removed.
 */
export const wantMoreGames = new Endpoint(
  async (id: ProfileId) =>
    listOf(
      await update(
        id,
        (now) =>
          // Counted on from what was wanted where their games made room (`withoutGames`), since this tab may still show them.
          now && {
            ...now,
            wanted: Math.min(Math.max(now.games.length, now.wanted) + GAMES_STEP, MOST_GAMES),
          },
      ),
    ),
  { schema: [Profile], sideEffect: true, name: 'wantMoreGames' },
);

/**
 * Takes in the games another tab loads, so each tab plays from all of them
 * (`StorageSync`). A person it removes needs nothing: the settings, which tabs
 * share too, no longer name them.
 */
export class ProfilesSync extends StorageSync {
  constructor() {
    super(PROFILES, (controller, key) => {
      const profile = savedUnder(key);
      if (!profile) return;
      controller.setResponse(getProfile, { site: profile.site, name: profile.name }, profile);
    });
  }
}

/** A page of a person's games to ask their site for. */
interface ProfilePage extends ProfileId {
  readonly ask: Ask;
}

/**
 * A page of a person's games, from their site, saved with the others as it
 * comes. Two tabs take turns, and one whose page the other has brought by
 * then asks for nothing.
 */
const loadProfilePage = new Endpoint(
  ({ ask, ...id }: ProfilePage) =>
    inTurn(keyOf(id), async () => {
      const before = saved(id);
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

/** `id` with their games on the device; undefined until the device answers. */
export const useProfile = (id: ProfileId | undefined): Profile | undefined =>
  useDLE(getProfile, id ?? null).data;

/**
 * Loads the pages `profile` is missing (`nextAsk`), one after the other for as
 * long as it is mounted, and says whether one is on its way, or why it failed.
 * `retry` asks again for the page that failed.
 */
export function useProfileLoading(profile: Profile | undefined) {
  const ctrl = useController();
  const ask = profile && nextAsk(profile, OPENED);
  const page = ask && { site: profile.site, name: profile.name, ask };
  const { loading, error } = useDLE(loadProfilePage, page ?? null);
  return {
    loading: !!page && loading,
    error,
    retry: async () => {
      if (page) await ctrl.fetch(loadProfilePage, page).catch(() => {});
    },
  };
}
