import { useController, useDLE } from '@data-client/react';
import { Collection, Endpoint, Entity } from '@data-client/rest';

import { readStorage, storageKey, writeStorage } from '@/context/storage';
import { type Ask, askGames, askKey, nextAsk, withPage } from '@/profile/load';
import {
  GAMES_STEP,
  type LoadedSpan,
  newProfile,
  parseProfiles,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  profileKey,
  profilesText,
} from '@/profile/profile';

import { StorageSync } from './storageSync';

/** Where the people the learner practises against are kept, with their games (`profilesText`). */
const KEY = storageKey('profiles');

/** When the app opened: each visit looks once for a person's newer games (`nextAsk`). */
const OPENED = Date.now();

/** A person the learner practises against, with their games on the device (src/profile/profile.ts). */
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
  const index = profiles.findIndex(isSame(id));
  if (index < 0) throw new Error(`${id.name} is no longer on this device.`);
  const profile = to(profiles[index]);
  if (profile !== profiles[index]) save(profiles.with(index, profile));
  return profile;
}

/**
 * The people the learner practises against, in the order they were added,
 * read from the device. They change only by the endpoints below, or by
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
    return profiles.some(isSame(id)) ? profiles : save([...profiles, newProfile(id)]);
  },
  { schema: getProfiles.schema, sideEffect: true, name: 'addProfile' },
);

/** Forgets `id` and their games, the inverse of `addProfile`. */
export const removeProfile = new Endpoint(
  async (id: ProfileId) => save(saved().filter((profile) => !isSame(id)(profile))),
  { schema: getProfiles.schema, sideEffect: true, name: 'removeProfile' },
);

/** Asks for `GAMES_STEP` more of `id`'s older games, which `useProfileLoading` then brings. */
export const wantMoreGames = new Endpoint(
  async (id: ProfileId) =>
    change(id, (profile) => ({ ...profile, wanted: profile.games.length + GAMES_STEP })),
  { schema: Profile, sideEffect: true, name: 'wantMoreGames' },
);

/** A page of a person's games to ask their site for. */
interface ProfilePage extends ProfileId {
  readonly ask: Ask;
}

/**
 * A page of a person's games, from their site, saved with the others as it
 * comes. Two tabs take turns, and one whose page the other has brought by
 * then asks for nothing: lichess answers one request at a time.
 */
const loadProfilePage = new Endpoint(
  ({ ask, ...id }: ProfilePage) =>
    inTurn(async () => {
      const wanted = (profile: ProfileGames) => {
        const next = nextAsk(profile, OPENED);
        return next && askKey(next) === askKey(ask);
      };
      const before = change(id, (profile) => profile);
      if (!wanted(before)) return [before];
      const page = await askGames(id, ask);
      // Forgotten and added again meanwhile, they start over without it.
      return [
        change(id, (profile) =>
          wanted(profile) ? withPage(profile, ask, page, Date.now()) : profile,
        ),
      ];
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
  },
);

/** Runs `work` while no other tab does; a phone, and a browser without locks, has nothing to wait for. */
const inTurn = <T>(work: () => Promise<T>): Promise<T> =>
  globalThis.navigator?.locks ? navigator.locks.request(KEY, work) : work();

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

/** Takes in the people another tab adds, forgets or loads games of (`StorageSync`). */
export class ProfilesSync extends StorageSync {
  constructor() {
    super(KEY, (controller) => controller.setResponse(getProfiles, saved()));
  }
}
