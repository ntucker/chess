/**
 * Players the app offers already trained: someone else ran the training, on far more games than a
 * device would, and the learner downloads what came of it. Each is a person with one account, whose
 * site is `PRETRAINED`, so two can share accounts: one plays as they do in blitz, another in bullet.
 * They come from the web site, not with the app: public/players/ has index.json, which lists them
 * (`PretrainedPlayer`), and a file for each (`playerFile`). scripts/players/ makes all of them.
 */
import { isObject, parseStoredObject } from '@/context/storage';
import type { Speed } from '@/import/game';
import { isMaiaRating, type MaiaRating } from '@/maia/ratings';

import {
  gameToSave,
  newProfile,
  parseGame,
  parseSiteAccount,
  PRETRAINED,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  type SiteAccount,
} from './profile';
import { type Trained, TRAINING_VERSION } from './training';

/** A player to download, as index.json lists them. */
export interface PretrainedPlayer {
  /** What the app calls them, which devices know them by: it never changes. */
  readonly name: string;
  /** Goes up each time they are trained anew. */
  readonly version: number;
  /** The day they were trained, `2027-01-01`. */
  readonly date: string;
  /** Their file, `PLAYER_FILE` and so on, beside index.json: another for each version. */
  readonly file: string;
  /** Its size. */
  readonly bytes: number;
  /** How many games they learned from. */
  readonly games: number;
  /** The Maia they started from. */
  readonly rating: MaiaRating;
  /** Whose games those were: all theirs. */
  readonly accounts: readonly SiteAccount[];
}

/** What a player's file is called, here and on the device, where networks trained there are kept too (src/resources/training.ts). */
const PLAYER_FILE = /^pretrained-[a-z\d-]+$/;

export const pretrainedId = ({ name }: Pick<PretrainedPlayer, 'name'>): ProfileId => ({
  site: PRETRAINED,
  name,
});

export const isPretrained = ({ site }: Pick<ProfileId, 'site'>) => site === PRETRAINED;

/** The players in index.json, leaving out any this version of the app can't read. */
export function parsePlayers(text: string): PretrainedPlayer[] {
  const { players } = parseStoredObject(text);
  return Array.isArray(players) ? players.flatMap((player) => parsePlayer(player) ?? []) : [];
}

export const playersText = (players: readonly PretrainedPlayer[]) =>
  `${JSON.stringify({ players }, null, 2)}\n`;

export function parsePlayer(saved: unknown): PretrainedPlayer | undefined {
  if (!isObject(saved) || !Array.isArray(saved.accounts)) return undefined;
  const { name, version, date, file, bytes, games, rating } = saved;
  if (typeof name !== 'string' || typeof date !== 'string' || typeof version !== 'number') return;
  if (typeof bytes !== 'number' || typeof games !== 'number' || !isMaiaRating(rating)) return;
  if (typeof file !== 'string' || !PLAYER_FILE.test(file)) return;
  const accounts = saved.accounts.flatMap((account: unknown) => parseSiteAccount(account) ?? []);
  return { name, version, date, file, bytes, games, rating, accounts };
}

/** What a player's network is to the app: trained on all it will ever learn from. */
export const pretrainedTraining = (player: PretrainedPlayer): Trained => ({
  network: player.file,
  version: TRAINING_VERSION,
  rating: player.rating,
  games: player.games,
  accounts: [{ ...pretrainedId(player), since: 0, until: 0 }],
});

/** A player with their `games`, which are all there are: nothing asks a site for more. */
export const pretrainedProfile = (id: ProfileId, games: readonly ProfileGame[]): ProfileGames => ({
  ...newProfile(id),
  games,
  complete: true,
  wanted: 0,
  checked: Infinity,
});

/** Starts a player's file, with the number of its layout: this app reads only this one. */
const MARK = 'PLAYER01';

/** Where the text starts: after the mark and the text's length. */
const TEXT_AT = MARK.length + 4;

/** What a player's file holds. */
export interface PlayerFile {
  /** Their newest games' openings, as text (`parsePlayerGames`): what they play where those have been. */
  readonly games: ArrayBuffer;
  /** The network that guesses their moves elsewhere, a .bin file. */
  readonly network: ArrayBuffer;
}

/** The file that holds `games`, the newest first, and `network`. */
export function playerFile(games: readonly ProfileGame[], network: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(
    // Only what playing as them reads: the network has learned the rest of each game.
    JSON.stringify(
      games.map(({ at, site, speed, side, moves, movedIn, rating }) => ({
        ...gameToSave({ at, site, speed, side, moves, movedIn, rating, later: [] }),
        site,
      })),
    ),
  );
  const file = new Uint8Array(TEXT_AT + text.length + network.length);
  file.set(Array.from(MARK, (letter) => letter.charCodeAt(0)));
  new DataView(file.buffer).setUint32(MARK.length, text.length, true);
  file.set(text, TEXT_AT);
  file.set(network, TEXT_AT + text.length);
  return file;
}

/** What `playerFile` put together. */
export function readPlayerFile(file: ArrayBuffer): PlayerFile {
  const mark = String.fromCharCode(
    ...new Uint8Array(file, 0, Math.min(MARK.length, file.byteLength)),
  );
  if (mark !== MARK) throw new Error("Not a player's file this app reads");
  const networkAt = TEXT_AT + new DataView(file).getUint32(MARK.length, true);
  return {
    games: file.slice(TEXT_AT, networkAt),
    network: file.slice(networkAt),
  };
}

/** Every pace a player's games may have: unlike a person's own (`PROFILE_SPEEDS`), bullet too. */
const SPEEDS: readonly Speed[] = ['bullet', 'blitz', 'rapid', 'classical'];

/** The games in a player's file. */
export function parsePlayerGames(text: string): ProfileGame[] {
  const games: unknown = JSON.parse(text);
  if (!Array.isArray(games)) return [];
  return games.flatMap((game: unknown) => {
    const site = isObject(game) && parseSiteAccount({ site: game.site, name: '' })?.site;
    return (site && parseGame(site, game, SPEEDS)) || [];
  });
}
