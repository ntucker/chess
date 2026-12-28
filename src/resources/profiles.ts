import { useController, useDLE } from '@data-client/react';
import { Collection, Endpoint, Entity } from '@data-client/rest';
import { useEffect, useEffectEvent } from 'react';

import { readStorage, storageKey, writeStorage } from '@/context/storage';
import { type Ask, askGames, askKey, nextAsk, withPage } from '@/profile/load';
import {
  GAMES_STEP,
  type LoadedSpan,
  MOST_GAMES,
  newProfile,
  parseProfiles,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  profileKey,
  profilesText,
} from '@/profile/profile';
import type { Opponent } from '@/opponent/opponent';

import { inTurn } from '@/sites/turn';

import { StorageSync } from './storageSync';

/** Where the people the learner practises against are kept, with their games (`profilesText`). */
const KEY = storageKey('profiles');

/** When the app opened: each visit looks once for a person's newer games (`nextAsk`). */
const OPENED = Date.now();

/** A person whose games are on the device (src/profile/profile.ts). */
export class Profile extends Entity implements ProfileGames {
  readonly site: ProfileId['site'] = 'lichess';
  readonly name: string = '';
  readonly games: readonly ProfileGame[] = [];
  readonly loaded: LoadedSpan | undefined = undefined;
  readonly complete: boolean = false;
  readonly wanted: number = 0;
  readonly checked: number = 0;
  readonly level: Opponent | undefined = undefined;

  pk() {
    return profileKey(this);
  }

  static key = 'Profile';
}

const saved = (): ProfileGames[] => parseProfiles(readStorage(KEY) ?? '');

/** Keeps `profiles` as the people on the device, and answers with them. */
const save = (profiles: ProfileGames[]) => {
  writeStorage(KEY, profilesText(profiles));
  return profiles;
};

const isSame = (a: ProfileId) => (b: ProfileId) => profileKey(a) === profileKey(b);

/** Changes one person as the device has them at that moment, so what another tab saved is kept. */
function change(id: ProfileId, to: (profile: ProfileGames) => ProfileGames): ProfileGames {
  const profiles = saved();
  const before = profiles.find(isSame(id));
  if (!before) throw new Error(`${id.name} is no longer on this device.`);
  const profile = to(before);
  save(profiles.map((kept) => (kept === before ? profile : kept)));
  return profile;
}

/**
 * The people whose games are on the device, the last added first,
 * read from it. They change only by the endpoints below, or by
 * another tab saving (`ProfilesSync`).
 *
 * ```ts
 * const profiles = useDLE(getProfiles).data;
 * ```
 */
export const getProfiles = new Endpoint(async () => saved(), {
  // One list, whatever the endpoint that answers with it takes.
  schema: new Collection([Profile], { argsKey: () => ({}) }),
  name: 'getProfiles',
  dataExpiryLength: Infinity,
});

/**
 * Adds `id` with no games yet (`useProfileLoading` brings them), or keeps them as they are.
 *
 * ```ts
 * await ctrl.fetch(addProfile, { site: 'lichess', name: 'erik' });
 * ```
 */
export const addProfile = new Endpoint(
  async (id: ProfileId) => {
    const profiles = saved();
    return profiles.some(isSame(id)) ? profiles : save([newProfile(id), ...profiles]);
  },
  { schema: getProfiles.schema, sideEffect: true, name: 'addProfile' },
);

/** Forgets `id` and their games, the inverse of `addProfile`. */
export const removeProfile = new Endpoint(
  async (id: ProfileId) => save(saved().filter((profile) => !isSame(id)(profile))),
  { schema: getProfiles.schema, sideEffect: true, name: 'removeProfile' },
);

/** Asks for `GAMES_STEP` more of `id`'s older games, up to `MOST_GAMES`, which `useProfileLoading` then brings. */
export const wantMoreGames = new Endpoint(
  async (id: ProfileId) =>
    change(id, (profile) => ({
      ...profile,
      wanted: Math.min(profile.games.length + GAMES_STEP, MOST_GAMES),
    })),
  { schema: Profile, sideEffect: true, name: 'wantMoreGames' },
);

/**
 * Sets how strong `id` plays where they have no game (`profileLevel`), in
 * place of near their rating. It shows at once, as a slider let go must.
 */
export const setProfileLevel = new Endpoint(
  async (id: ProfileId, level: Opponent) => change(id, (profile) => ({ ...profile, level })),
  {
    schema: Profile,
    sideEffect: true,
    name: 'setProfileLevel',
    getOptimisticResponse(snap, id, level) {
      const profile = snap.get(Profile, id);
      if (!profile) throw snap.abort;
      return { ...profile, level };
    },
  },
);

/** How long after a page fails it is asked for again. */
const RETRY_MS = 60 * 1000;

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
    inTurn(KEY, async () => {
      // As the device has them, unless they were forgotten, or this page came meanwhile.
      const missing = () => {
        const profile = saved().find(isSame(id));
        const next = profile && nextAsk(profile, OPENED);
        return next && askKey(next) === askKey(ask);
      };
      if (missing()) {
        const page = await askGames(id, ask);
        if (missing()) return [change(id, (profile) => withPage(profile, ask, page, Date.now()))];
      }
      return saved().filter(isSame(id));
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
    // As long as a site that refuses one asks to wait: showing the person again asks nothing sooner.
    errorExpiryLength: RETRY_MS,
  },
);

/**
 * `id` with their games on the device; undefined until the device answers, and
 * where they aren't on it.
 */
export function useProfile(id: ProfileId | undefined): Profile | undefined {
  const profiles = useDLE(getProfiles).data;
  return id && profiles?.find(isSame(id));
}

/**
 * Loads the pages `profile` is missing (`nextAsk`), one after the other for as
 * long as it is mounted, and says whether one is on its way, or why it failed.
 * One that failed is asked for again after a minute, or at once by `retry`.
 */
export function useProfileLoading(profile: Profile | undefined) {
  const ctrl = useController();
  const ask = profile && nextAsk(profile, OPENED);
  const page = ask && { site: profile.site, name: profile.name, ask };
  const { loading, error } = useDLE(loadProfilePage, page ?? null);
  const retry = async () => {
    if (page) await ctrl.fetch(loadProfilePage, page).catch(() => {});
  };
  const retryLater = useEffectEvent(() => void retry());
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(retryLater, RETRY_MS);
    return () => clearTimeout(timer);
  }, [error]);
  return { loading: !!page && loading, error, retry };
}

/** Takes in the people another tab adds, forgets or loads games of (`StorageSync`). */
export class ProfilesSync extends StorageSync {
  constructor() {
    super(KEY, (controller) => controller.setResponse(getProfiles, saved()));
  }
}
