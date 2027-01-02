/**
 * Players the app offers already trained: someone else ran the training, on far more games than a
 * device would, and the learner downloads what came of it. Each is a person with one account, whose
 * site is `PRETRAINED`, so two can share accounts: one plays as they do in blitz, another in bullet.
 * They come from the web site, not with the app: public/players/ has, in the folder `PLAYERS_FORMAT`
 * names, index.json, which lists them (`PretrainedPlayer`), and the files of each: the network
 * (`file`.bin) and the games (`file`-games.json). scripts/players/ makes all of them.
 */
import { isObject, oneOf, parseStoredObject } from '@/context/storage';
import { GAME_SITES } from '@/game/origin';
import type { Speed } from '@/import/game';
import { isMaiaRating, type MaiaRating } from '@/maia/ratings';
import type { Steps } from '@/slices';

import {
  gameToSave,
  newProfile,
  parseGame,
  parseSiteAccount,
  PRETRAINED,
  PROFILE_SPEEDS,
  type ProfileGame,
  type ProfileGames,
  type ProfileId,
  type SiteAccount,
} from './profile';
import { type Trained, TRAINING_VERSION } from './training';

/**
 * How the files are laid out: the list, the games as `gameToSave` has them, and the network. Raise
 * it when this app can't read earlier ones. An app reads only those of its own, so the folder
 * before stays for those who haven't updated, and a player downloaded from it is there to get again.
 */
export const PLAYERS_FORMAT = 1;

/** A player to download, as index.json lists them. */
export interface PretrainedPlayer {
  /** What the app calls them, which devices know them by: it never changes. */
  readonly name: string;
  /** Goes up each time they are trained anew. */
  readonly version: number;
  /** The day they were trained, `2027-01-01`. */
  readonly date: string;
  /** What the names of their files start with; each version has its own. */
  readonly file: string;
  /** The size of both, before the site compresses them. */
  readonly bytes: number;
  /** How many games they learned from. */
  readonly games: number;
  /** The Maia they started from. */
  readonly rating: MaiaRating;
  /** Whose games those were: all theirs. */
  readonly accounts: readonly SiteAccount[];
}

/** What the name of each player's files starts with. */
export const FILE_START = 'pretrained-';

/** The only names taken from index.json, which become addresses, and files on the device. */
const PLAYER_FILE = new RegExp(`^${FILE_START}[a-z\\d-]+$`);

export const pretrainedId = ({ name }: Pick<PretrainedPlayer, 'name'>): ProfileId => ({
  site: PRETRAINED,
  name,
});

export const isPretrained = ({ site }: Pick<ProfileId, 'site'>) => site === PRETRAINED;

/** The players in index.json, leaving out any this version of the app can't read. Throws where `text` is no such list. */
export function parsePlayers(text: string): PretrainedPlayer[] {
  const { players } = parseStoredObject(text);
  if (!Array.isArray(players)) throw new Error('Not a list of players');
  return players.flatMap((player) => parsePlayer(player) ?? []);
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

/** What a player's network is to the app. It learns no more on the device, so nothing reads which games it learned from. */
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

/** Their newest games' openings as text (`parsePlayerGames`): only what playing as them reads, as the network has learned the rest of each game. */
export const playerGamesText = (games: readonly ProfileGame[]) =>
  JSON.stringify(
    games.map(({ at, site, speed, side, moves, movedIn, rating }) =>
      gameToSave({ at, site, speed, side, moves, movedIn, rating, later: [] }),
    ),
  );

/** Every pace a player's games may have: unlike a person's own (`PROFILE_SPEEDS`), bullet too. */
export const PLAYER_SPEEDS: readonly Speed[] = ['bullet', ...PROFILE_SPEEDS];

/** The games saved as `text` (`playerGamesText`), without any that is damaged. */
export function* parsePlayerGames(text: string): Steps<ProfileGame[]> {
  const saved: unknown = JSON.parse(text);
  const games: ProfileGame[] = [];
  for (const game of Array.isArray(saved) ? saved : []) {
    const site = isObject(game) && oneOf(GAME_SITES, game.site);
    const read = site && parseGame(site, game, PLAYER_SPEEDS);
    if (read) games.push(read);
    yield;
  }
  return games;
}
