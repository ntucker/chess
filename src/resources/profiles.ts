import { useController, useDLE } from '@data-client/react';
import { Endpoint, Entity, Invalidate } from '@data-client/rest';

import { clearStorage, readStorage, storageKey, writeStorage } from '@/context/storage';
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
import { inTurn } from '@/sites/turn';

/** Where a person's games are kept (`profileText`): a page of one's leaves the others' alone. */
const keyOf = (id: ProfileId) => storageKey(`profile/${profileKey(id)}`);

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

/** `id`'s games as the device has them now, which another tab may have changed. */
const saved = (id: ProfileId) => parseProfile(readStorage(keyOf(id)) ?? '');

/** Keeps `profile` on the device, and answers with it. */
const save = (profile: ProfileGames) => {
  writeStorage(keyOf(profile), profileText(profile));
  return profile;
};

/**
 * `id` with their games on the device: none at first, which starts keeping
 * them, until `useProfileLoading` brings some.
 *
 * ```ts
 * const profile = useDLE(getProfile, { site: 'lichess', name: 'erik' }).data;
 * ```
 */
export const getProfile = new Endpoint(async (id: ProfileId) => saved(id) ?? save(newProfile(id)), {
  schema: Profile,
  name: 'getProfile',
  dataExpiryLength: Infinity,
});

/** Takes `id`'s games off the device. */
export const forgetProfile = new Endpoint(
  async (id: ProfileId) => {
    clearStorage(keyOf(id));
    return id;
  },
  { schema: new Invalidate(Profile), sideEffect: true, name: 'forgetProfile' },
);

/** Asks for `GAMES_STEP` more of `id`'s older games, up to `MOST_GAMES`, which `useProfileLoading` then brings. */
export const wantMoreGames = new Endpoint(
  async (id: ProfileId) => {
    const profile = saved(id) ?? newProfile(id);
    return save({ ...profile, wanted: Math.min(profile.games.length + GAMES_STEP, MOST_GAMES) });
  },
  { schema: Profile, sideEffect: true, name: 'wantMoreGames' },
);

/** How long after a page fails it is asked for again, as long as a site that refuses one asks to wait. */
export const RETRY_MS = 60 * 1000;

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
      // As kept now, unless they were forgotten, or this page came meanwhile.
      const missingIt = () => {
        const profile = saved(id);
        const next = profile && nextAsk(profile, OPENED);
        return next && askKey(next) === askKey(ask) ? profile : undefined;
      };
      if (missingIt()) {
        const page = await askGames(id, ask);
        const profile = missingIt();
        if (profile) return [save(withPage(profile, ask, page, Date.now()))];
      }
      return [saved(id)].filter((profile) => profile !== undefined);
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
    errorExpiryLength: RETRY_MS,
  },
);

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
