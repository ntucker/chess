/**
 * An account on lichess or chess.com whose games the device keeps, for the
 * app to play as its player does. It is read and saved through
 * src/resources/profiles.ts, and loaded a page at a time by `load.ts`. A
 * person (`person.ts`) has one or more, and plays through `opponent.ts`.
 */
import { isObject, oneOf, parseStoredObject, storageKey } from '@/context/storage';
import {
  chesscomComputerPage,
  GAME_SITES,
  gameLink,
  type GameLinkTarget,
  type GameOrigin,
  type GameSite,
  type PgnResult,
  pgnResult,
} from '@/game/origin';
import { type Color, COLORS, moverAt } from '@/game/replay';
import type { Speed } from '@/import/game';
import { USERNAME } from '@/import/input';
import type { Uci } from '@/lesson/lesson';
import { describeOpponent, type Opponent, opponentEngine, OPPONENTS } from '@/opponent/opponent';

import { movesText, parseMovesText } from './moveText';

/**
 * Whose games: a player's name on one site, matched in any case, as both sites match it, or that of
 * one the learner downloaded already trained (`pretrained.ts`), whose games come with them.
 */
export interface ProfileId {
  readonly site: GameSite | typeof PRETRAINED;
  readonly name: string;
}

/** In the place of a site, for a player who is downloaded already trained. */
export const PRETRAINED = 'pretrained';

/** An account on a site, which has its games. */
export interface SiteAccount extends ProfileId {
  readonly site: GameSite;
}

/** A player met in a game or a list of them, and how strong they are there, when it says. */
export interface MetPlayer {
  readonly id: SiteAccount;
  readonly rating: number | undefined;
}

/** The player who had `side` in a game played elsewhere: none where its site isn't known, or nobody there has that name. */
export function playerOf(
  { players, ratings, from }: GameOrigin,
  side: Color,
): MetPlayer | undefined {
  const name = players?.[side];
  const link = gameLink(from);
  if (!link || !name || !USERNAME.test(name) || isNobody(link, name)) return undefined;
  return { id: { site: link.site, name }, rating: ratings?.[side] };
}

/**
 * Whether `name`, which reads like an account's, is nobody's: what lichess
 * calls whoever played without one, or a chess.com computer player.
 */
const isNobody = ({ site, url }: GameLinkTarget, name: string) =>
  site === 'lichess' ? name.toLowerCase() === 'anonymous' : chesscomComputerPage(url);

/** One of their games, as far as the app reads it. */
export interface ProfileGame {
  /** When it started, in seconds since 1970. */
  readonly at: number;
  /** Where it was played, which `rating` and `against` are of. */
  readonly site: GameSite;
  /** Its pace, one of `PROFILE_SPEEDS`, or any for one downloaded already trained. */
  readonly speed: Speed;
  /** The side they played. */
  readonly side: Color;
  /** Its first `PROFILE_PLIES` moves, both sides'. */
  readonly moves: readonly Uci[];
  /** The moves after those, both sides', kept for a network trained on them alone to learn from. */
  readonly later: readonly Uci[];
  /**
   * The `positionHash` of each position they moved in, in order. `moves` says
   * as much, but replaying 500 games takes a phone seconds, at every start.
   */
  readonly movedIn: readonly string[];
  /** Their rating then, on their site. */
  readonly rating?: number;
  /** Their opponent's rating then. */
  readonly against?: number;
  /** How it ended. */
  readonly result?: PgnResult;
  /** The opening's name, as their site has it. */
  readonly opening?: string;
  /** The game's page. */
  readonly from?: string;
}

/** Tells a game from any other: two can have started in the same second. */
export const gameKey = ({ at, from }: ProfileGame) => `${at} ${from}`;

/** An account's games on the device, and how far its site has been asked. */
export interface ProfileGames extends ProfileId {
  /** Newest first. */
  readonly games: readonly ProfileGame[];
  /**
   * The stretch of time whose games are all here, in seconds since 1970:
   * loading carries on from its ends. Undefined until a page brings a game.
   */
  readonly loaded: LoadedSpan | undefined;
  /** Whether they have no game older than `loaded`. */
  readonly complete: boolean;
  /** How many games to load, while they have that many. */
  readonly wanted: number;
  /** When their site last had no newer game, in milliseconds since 1970; 0 before the first page. */
  readonly checked: number;
}

export interface LoadedSpan {
  readonly from: number;
  readonly to: number;
}

/** `side`'s own of a game's `moves`. */
export const movesOf = (side: Color, moves: readonly Uci[]) =>
  moves.filter((_, ply) => moverAt(ply) === side);

/** The paces whose games count: a bullet game's moves say less about a person's openings. */
export const PROFILE_SPEEDS: readonly Speed[] = ['blitz', 'rapid', 'classical'];

/** How many moves of each game count as its opening (`ProfileGame.moves`), both sides': past move 12 two games hardly ever still agree. */
export const PROFILE_PLIES = 24;

/** How many games load at first, and how many more each time the learner asks. */
export const GAMES_STEP = 500;

/** The most of an account's games the device keeps, about 450 characters each: the web gives the app 5 million. */
export const MOST_GAMES = 2000;

/** Names an account across the app: the same for a name typed in any case. Without a space, which a pretrained name may have: others put several in one line. */
export const profileKey = ({ site, name }: ProfileId) =>
  `${site}/${name.toLowerCase().replaceAll(' ', '-')}`;

/** The account that names `id`, a person or an account with more to it. */
export const idOf = ({ site, name }: ProfileId): ProfileId => ({ site, name });

/** What every account's games are kept under. */
export const PROFILES = storageKey('games/');

/**
 * What versions of the app that kept only openings had them under. Such a version still open in
 * another tab reads whole games as none, and one key for both would have each load its own over
 * the other's without end.
 */
export const OPENINGS_ONLY = storageKey('profile/');

/** Where an account's games are kept (`profileText`). */
export const profileStorageKey = (id: ProfileId) => `${PROFILES}${profileKey(id)}`;

/** An account none of whose games are loaded yet. */
export const newProfile = ({ site, name }: ProfileId): ProfileGames => ({
  site,
  name,
  games: [],
  loaded: undefined,
  complete: false,
  wanted: GAMES_STEP,
  checked: 0,
});

/** `profile` with none of its games, wanting as many again: a page can bring more than were wanted. */
export const withoutGames = ({
  wanted,
  games,
  ...id
}: ProfileId & { readonly wanted: number; readonly games: readonly unknown[] }): ProfileGames => ({
  ...newProfile(id),
  wanted: Math.min(Math.max(wanted, games.length), MOST_GAMES),
});

/** Whether as many of `profile`'s games as wanted are loaded, or all they have played. */
export const hasWanted = ({ complete, games, wanted }: ProfileGames) =>
  complete || games.length >= wanted;

/** Their rating in their latest rated game, if any has one. */
export const profileRating = (games: readonly Pick<ProfileGame, 'rating'>[]) =>
  games.find(({ rating }) => rating)?.rating;

/**
 * How much a chess.com rating is raised to compare it with a lichess one,
 * which the opponents' ratings are close to. The two sites publish no table;
 * players' own accounts run 100 to 200 apart at club level.
 */
const CHESSCOM_BELOW = 150;

/** `rating` on `site` as the lichess rating of someone as strong. */
export const lichessRating = (site: ProfileId['site'], rating: number) =>
  site === 'chess.com' ? rating + CHESSCOM_BELOW : rating;

/** The opponent whose strength is nearest `rating` on `site`, if it is known: who plays where the person's games don't say. */
export function levelFor(
  site: ProfileId['site'],
  rating: number | undefined,
): Opponent | undefined {
  if (!rating) return undefined;
  const strength = lichessRating(site, rating);
  const away = (opponent: Opponent) => Math.abs(describeOpponent(opponent).rating - strength);
  return PEOPLES_LEVELS.reduce((best, step) => (away(step) < away(best) ? step : best));
}

/** Every step a person may be as strong as: nobody plays like Stockfish. */
const PEOPLES_LEVELS = OPPONENTS.filter((opponent) =>
  ['maia', 'patricia'].includes(opponentEngine(opponent).engine),
);

/** The shape `profileText` writes; a save in another version reads as one without games, and loads as many again. The players to download have games in this shape too, which `pretrained.ts` must go on reading when it changes. */
const VERSION = 4;

/** `profile` as the text the device keeps, each game's lists in one string, its moves the shortest (`movesText`), which takes much less room, and the site once. */
export const profileText = (profile: ProfileGames) =>
  JSON.stringify({
    version: VERSION,
    ...profile,
    games: profile.games.map((game) => ({ ...gameToSave(game), site: undefined })),
  });

/** `game` as it is saved (`parseGame`). */
export const gameToSave = (game: ProfileGame) => ({
  ...game,
  moves: movesText(game.moves),
  later: movesText(game.later),
  movedIn: game.movedIn.join(' '),
});

/** The account saved as `text` (`profileText`), without any game that is damaged. */
export function parseProfile(text: string): ProfileGames | undefined {
  const { version, games, loaded, complete, wanted, checked, ...saved } = parseStoredObject(text);
  const id = parseSiteAccount(saved);
  if (!id || !Array.isArray(games)) return undefined;
  const asked = parseWanted(wanted);
  if (version !== VERSION) return withoutGames({ ...id, wanted: asked, games });
  return {
    ...newProfile(id),
    wanted: asked,
    games: games.flatMap((game: unknown) => parseGame(id.site, game) ?? []),
    loaded:
      isObject(loaded) && typeof loaded.from === 'number' && typeof loaded.to === 'number'
        ? { from: loaded.from, to: loaded.to }
        : undefined,
    complete: complete === true,
    checked: typeof checked === 'number' ? checked : 0,
  };
}

const parseWanted = (saved: unknown) =>
  typeof saved === 'number' && saved > 0 ? Math.min(saved, MOST_GAMES) : GAMES_STEP;

/** An account as saved, in a setting or with its games. */
export function parseProfileId(saved: unknown): ProfileId | undefined {
  if (isObject(saved) && saved.site === PRETRAINED && typeof saved.name === 'string') {
    return { site: PRETRAINED, name: saved.name };
  }
  return parseSiteAccount(saved);
}

/** `parseProfileId` of an account on a site. */
export function parseSiteAccount(saved: unknown): SiteAccount | undefined {
  if (!isObject(saved) || typeof saved.name !== 'string') return undefined;
  const site = oneOf(GAME_SITES, saved.site);
  return site && { site, name: saved.name };
}

/** The game of `site` saved as `gameToSave` makes it, at one of `speeds`; undefined where it is damaged. */
export function parseGame(
  site: GameSite,
  saved: unknown,
  speeds = PROFILE_SPEEDS,
): ProfileGame | undefined {
  if (
    !isObject(saved) ||
    typeof saved.at !== 'number' ||
    typeof saved.moves !== 'string' ||
    typeof saved.later !== 'string' ||
    typeof saved.movedIn !== 'string'
  ) {
    return undefined;
  }
  const side = oneOf(COLORS, saved.side);
  const speed = oneOf(speeds, saved.speed);
  if (!side || !speed) return undefined;
  const moves = parseMovesText(saved.moves);
  const later = parseMovesText(saved.later);
  if (!moves || !later) return undefined;
  const movedIn = saved.movedIn.split(' ');
  // One position for each move of theirs, which counting them relies on.
  if (movedIn.length !== movesOf(side, moves).length) return undefined;
  return {
    at: saved.at,
    site,
    speed,
    side,
    moves,
    later,
    movedIn,
    rating: typeof saved.rating === 'number' ? saved.rating : undefined,
    against: typeof saved.against === 'number' ? saved.against : undefined,
    result: typeof saved.result === 'string' ? pgnResult(saved.result) : undefined,
    opening: typeof saved.opening === 'string' ? saved.opening : undefined,
    from: typeof saved.from === 'string' ? saved.from : undefined,
  };
}
