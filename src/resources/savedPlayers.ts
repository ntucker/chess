import { Endpoint } from '@data-client/rest';

import {
  clearStorage,
  parseStoredObject,
  readStorage,
  storageKey,
  storedKeys,
} from '@/context/storage';
import { readSavedFile, savedFiles } from '@/files/savedFile';
import {
  FILE_START,
  isPretrained,
  parsePlayer,
  parsePlayerGames,
  PLAYERS_FORMAT,
  pretrainedId,
  type PretrainedPlayer,
  pretrainedProfile,
} from '@/profile/pretrained';
import { type ProfileGames, type ProfileId, profileKey } from '@/profile/profile';
import { inSlices } from '@/slices';

import { clearLeftovers, keepFile, keepKnown } from './keeping';
import { changingProfiles } from './savedProfile';

/**
 * The pretrained players on the device (src/profile/pretrained.ts): under this and their
 * `profileKey`, what index.json said of each. Their network is a file under the name of theirs, as
 * those trained here are (`trainedNetwork`), and their games are another (`gamesFile`), being too
 * many for storage. Without both files a player counts as not there.
 */
export const PLAYERS = storageKey(`player/${PLAYERS_FORMAT}/`);

const keyOf = (id: ProfileId) => PLAYERS + profileKey(id);

const gamesFile = ({ file }: PretrainedPlayer) => `${file}-games`;
const filesOf = (player: PretrainedPlayer) => [player.file, gamesFile(player)];

const playerUnder = (key: string) => parsePlayer(parseStoredObject(readStorage(key) ?? ''));

/** What the device knows of the pretrained player `id`, whether or not it still has their files. */
export const knownPlayer = (id: ProfileId) => playerUnder(keyOf(id));

/** `id` as downloaded, if it is a pretrained player whose files the device still has. */
export async function savedPlayer(id: ProfileId): Promise<PretrainedPlayer | undefined> {
  const player = isPretrained(id) ? knownPlayer(id) : undefined;
  const files = player && (await savedFiles());
  return files && filesOf(player).every((file) => files.includes(file)) ? player : undefined;
}

/** `savedPlayer`, for the store. */
export const getSavedPlayer = new Endpoint(
  async (id: ProfileId) => ({ player: await savedPlayer(id) }),
  {
    name: 'getSavedPlayer',
    key: (id: ProfileId) => `getSavedPlayer ${profileKey(id)}`,
    dataExpiryLength: Infinity,
  },
);

/** Every pretrained player the device knows of, whether or not anything still names them. */
export const savedPlayers = (): readonly ProfileId[] => playersKept().map(pretrainedId);

const playersKept = () => storedKeys(PLAYERS).flatMap((key) => playerUnder(key) ?? []);

/** The `profileKey` of whoever is kept under `key`. */
export const playerKey = (key: string) => key.slice(PLAYERS.length);

/** A pretrained player with their games: none where the device doesn't have them. */
export async function playerProfile(id: ProfileId): Promise<ProfileGames> {
  const player = await savedPlayer(id);
  const games = player && (await readSavedFile(gamesFile(player)));
  return pretrainedProfile(
    id,
    games ? await inSlices(parsePlayerGames(new TextDecoder().decode(games))) : [],
  );
}

/** A player's files, as the site has them (src/profile/pretrained.ts). */
export interface PlayerFiles {
  readonly network: ArrayBuffer;
  readonly games: ArrayBuffer;
}

/**
 * Keeps `player` and their files on the device, in the place of `before`, what it knew of them as
 * the download started. Answers whether it has them: not if they were removed since, and another
 * tab may have brought a later version, which stays. Rejects where
 * that one has lost its files, and with a `NoRoomError` where they can't.
 */
export const keepPlayer = (
  player: PretrainedPlayer,
  { games, network }: PlayerFiles,
  before: PretrainedPlayer | undefined,
) =>
  changingProfiles(async () => {
    const now = knownPlayer(pretrainedId(player));
    if (before && !now) return false;
    if (now && now.version > player.version) {
      if (await savedPlayer(pretrainedId(player))) return true;
      throw new Error(`${player.file}: its later version lost its files`);
    }
    try {
      await keepFile(gamesFile(player), games);
      await keepFile(player.file, network);
      keepKnown(keyOf(pretrainedId(player)), JSON.stringify(player));
      return true;
    } finally {
      await clearUnknown();
    }
  });

/** Forgets a pretrained player: whoever calls it has `changingProfiles`' turn. */
export async function forgetPlayer(id: ProfileId) {
  clearStorage(keyOf(id));
  await clearUnknown();
}

/** Takes the files of players, or versions of them, that nothing tells of any more off the device. */
const clearUnknown = () => clearLeftovers(FILE_START, playersKept().flatMap(filesOf));
