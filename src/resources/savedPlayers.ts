import { Endpoint } from '@data-client/rest';

import {
  clearStorage,
  parseStoredObject,
  readStorage,
  storageKey,
  storedKeys,
  writeStorage,
} from '@/context/storage';
import { readSavedFile, removeSavedFile, savedFiles, writeSavedFile } from '@/files/savedFile';
import {
  isPretrained,
  parsePlayer,
  parsePlayerGames,
  type PlayerFile,
  pretrainedId,
  type PretrainedPlayer,
  pretrainedProfile,
} from '@/profile/pretrained';
import { type ProfileGames, type ProfileId, profileKey } from '@/profile/profile';

import { changingProfiles } from './savedProfile';

/**
 * The pretrained players on the device (src/profile/pretrained.ts): under this and their
 * `profileKey`, what index.json said of each. Their network is a file under the name of theirs, as
 * those trained here are (`trainedNetwork`), and their games are another (`gamesFile`), being too
 * many for storage. Without both files a player counts as not there.
 */
export const PLAYERS = storageKey('player/');

const keyOf = (id: ProfileId) => PLAYERS + profileKey(id);

const gamesFile = ({ file }: PretrainedPlayer) => `${file}-games`;
const filesOf = (player: PretrainedPlayer) => [player.file, gamesFile(player)];

const playerUnder = (key: string) => parsePlayer(parseStoredObject(readStorage(key) ?? ''));

/** `id` as downloaded, if it is a pretrained player whose files the device still has. */
export async function savedPlayer(id: ProfileId): Promise<PretrainedPlayer | undefined> {
  const player = isPretrained(id) ? playerUnder(keyOf(id)) : undefined;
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
export const savedPlayers = (): readonly ProfileId[] =>
  storedKeys(PLAYERS).flatMap((key) => {
    const player = playerUnder(key);
    return player ? [pretrainedId(player)] : [];
  });

/** The `profileKey` of whoever is kept under `key`. */
export const playerKey = (key: string) => key.slice(PLAYERS.length);

/** A pretrained player with their games: none where the device doesn't have them. */
export async function playerProfile(id: ProfileId): Promise<ProfileGames> {
  const player = await savedPlayer(id);
  const games = player && (await readSavedFile(gamesFile(player)));
  return pretrainedProfile(id, games ? parsePlayerGames(new TextDecoder().decode(games)) : []);
}

/** Keeps `player` and what their file holds on the device, in the place of any earlier version. Rejects when there is no room. */
export async function keepPlayer(player: PretrainedPlayer, { games, network }: PlayerFile) {
  const key = keyOf(pretrainedId(player));
  await changingProfiles(async () => {
    try {
      await writeSavedFile(gamesFile(player), games);
      await writeSavedFile(player.file, network);
      writeStorage(key, JSON.stringify(player));
      // Only this visit has it, which isn't enough for files that stay.
      if (!storedKeys(key).length) {
        clearStorage(key);
        throw new Error('Storage is blocked or full');
      }
    } finally {
      await clearLeftovers();
    }
  });
}

/** Forgets a pretrained player: whoever calls it has `changingProfiles`' turn. */
export async function forgetPlayer(id: ProfileId) {
  clearStorage(keyOf(id));
  await clearLeftovers();
}

/** Takes the files of players, or versions of them, that nothing tells of any more off the device. One that doesn't go is left for the next time. */
async function clearLeftovers() {
  const known = new Set(
    storedKeys(PLAYERS).flatMap((key) => {
      const player = playerUnder(key);
      return player ? filesOf(player) : [];
    }),
  );
  try {
    const leftover = (await savedFiles()).filter(
      (name) => name.startsWith('pretrained-') && !known.has(name),
    );
    await Promise.all(leftover.map(removeSavedFile));
  } catch (error) {
    console.error(error);
  }
}
