/**
 * A person: a player of lichess or chess.com whose games the device keeps,
 * for the app to play as they do. It is read
 * and saved through src/resources/profiles.ts, loaded a page at a time by
 * `src/profile/load.ts`, and plays through `src/profile/opponent.ts`.
 */
import { isObject, parseStoredObject } from '@/context/storage';
import { GAME_SITES, type GameSite, type PgnResult, pgnResult } from '@/game/origin';
import { type Color, COLORS } from '@/game/replay';
import type { Speed } from '@/import/game';
import type { Uci } from '@/lesson/lesson';
import { describeOpponent, type Opponent, opponentEngine, OPPONENTS } from '@/opponent/opponent';

/** Whose games: a player's name on one site, matched in any case, as both sites match it. */
export interface ProfileId {
  readonly site: GameSite;
  readonly name: string;
}

/** One of their games, as far as the app reads it. */
export interface ProfileGame {
  /** When it started, in seconds since 1970. */
  readonly at: number;
  /** The side they played. */
  readonly side: Color;
  /** Its first `PROFILE_PLIES` moves, both sides'. */
  readonly moves: readonly Uci[];
  /**
   * The `positionHash` of each position they moved in, in order. `moves` says
   * as much, but replaying 500 games takes a phone seconds, at every start.
   */
  readonly movedIn: readonly string[];
  /** Their rating then, on their site. */
  readonly rating?: number;
  /** How it ended. Nothing reads it yet, but games loaded without it would all have to load again. */
  readonly result?: PgnResult;
  /** The game's page. */
  readonly from?: string;
}

/** A person's games on the device, and how far their site has been asked. */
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
  /** The strength the learner gave them where they have no game; undefined is near their rating. */
  readonly level: Opponent | undefined;
}

export interface LoadedSpan {
  readonly from: number;
  readonly to: number;
}

/** `side`'s own of a game's `moves`. */
export const movesOf = (side: Color, moves: readonly Uci[]) =>
  moves.filter((_, ply) => (ply % 2 === 0) === (side === 'white'));

/** The paces whose games count: a bullet game's moves say less about a person's openings. */
export const PROFILE_SPEEDS: readonly Speed[] = ['blitz', 'rapid', 'classical'];

/** How many moves of each game are kept, both sides': past move 12 two games hardly ever still agree. */
export const PROFILE_PLIES = 24;

/** How many games load at first, and how many more each time the learner asks. */
export const GAMES_STEP = 500;

/** The most of a person's games the device keeps, about 400 characters each: the web gives the app 5 million. */
export const MOST_GAMES = 2000;

/** Names a person across the app: the same for a name typed in any case. */
export const profileKey = ({ site, name }: ProfileId) => `${site}/${name.toLowerCase()}`;

/** A person none of whose games are loaded yet. */
export const newProfile = ({ site, name }: ProfileId): ProfileGames => ({
  site,
  name,
  games: [],
  loaded: undefined,
  complete: false,
  wanted: GAMES_STEP,
  checked: 0,
  level: undefined,
});

/** Who plays as strong as they do, where they have no game; undefined while nothing says how strong. */
export function profileLevel({ site, games, level }: ProfileGames): Opponent | undefined {
  const rating = profileRating(games);
  return level ?? (rating === undefined ? undefined : levelFor(site, rating));
}

/** Their rating in their latest rated game, if any has one. */
export const profileRating = (games: readonly Pick<ProfileGame, 'rating'>[]) =>
  games.find(({ rating }) => rating)?.rating;

/**
 * How much a chess.com rating is raised to compare it with a lichess one,
 * which the opponents' ratings are close to. The two sites publish no table;
 * players' own accounts run 100 to 200 apart at club level.
 */
const CHESSCOM_BELOW = 150;

/** The opponent whose strength is nearest `rating` on `site`: who plays where the person has no game. */
export function levelFor(site: GameSite, rating: number): Opponent {
  const strength = site === 'chess.com' ? rating + CHESSCOM_BELOW : rating;
  const away = (opponent: Opponent) => Math.abs(describeOpponent(opponent).rating - strength);
  return PEOPLES_LEVELS.reduce((best, step) => (away(step) < away(best) ? step : best));
}

/** Every step a person may be as strong as: nobody plays like Stockfish. */
const PEOPLES_LEVELS = OPPONENTS.filter((opponent) =>
  ['maia', 'patricia'].includes(opponentEngine(opponent).engine),
);

/** The shape `profilesText` writes; a save in another version reads as nobody. */
const VERSION = 1;

/** `profiles` as the text the device keeps, each game's lists in one string, which takes a third less room. */
export const profilesText = (profiles: readonly ProfileGames[]) =>
  JSON.stringify({
    version: VERSION,
    profiles: profiles.map((profile) => ({
      ...profile,
      games: profile.games.map((game) => ({
        ...game,
        moves: game.moves.join(' '),
        movedIn: game.movedIn.join(' '),
      })),
    })),
  });

/** The people saved as `text` (`profilesText`), leaving out one, or a game of theirs, that is damaged. */
export function parseProfiles(text: string): ProfileGames[] {
  const { version, profiles } = parseStoredObject(text);
  if (version !== VERSION || !Array.isArray(profiles)) return [];
  return profiles.flatMap((profile: unknown) => parseProfile(profile) ?? []);
}

function parseProfile(saved: unknown): ProfileGames | undefined {
  if (!isObject(saved) || !Array.isArray(saved.games)) return undefined;
  const id = parseProfileId(saved);
  if (!id) return undefined;
  const { loaded, complete, wanted, checked } = saved;
  return {
    ...id,
    games: saved.games.flatMap((game: unknown) => parseGame(game) ?? []),
    loaded:
      isObject(loaded) && typeof loaded.from === 'number' && typeof loaded.to === 'number'
        ? { from: loaded.from, to: loaded.to }
        : undefined,
    complete: complete === true,
    wanted: typeof wanted === 'number' ? wanted : GAMES_STEP,
    checked: typeof checked === 'number' ? checked : 0,
    level: OPPONENTS.find((opponent) => opponent === saved.level),
  };
}

/** A person as saved, in a setting or with their games. */
export function parseProfileId(saved: unknown): ProfileId | undefined {
  if (!isObject(saved) || typeof saved.name !== 'string') return undefined;
  const site = GAME_SITES.find((known) => known === saved.site);
  return site && { site, name: saved.name };
}

function parseGame(saved: unknown): ProfileGame | undefined {
  if (
    !isObject(saved) ||
    typeof saved.at !== 'number' ||
    typeof saved.moves !== 'string' ||
    typeof saved.movedIn !== 'string'
  ) {
    return undefined;
  }
  const side = COLORS.find((color) => color === saved.side);
  if (!side) return undefined;
  const moves = saved.moves.split(' ');
  const movedIn = saved.movedIn.split(' ');
  // One position for each move of theirs, which counting them relies on.
  if (movedIn.length !== movesOf(side, moves).length) return undefined;
  return {
    at: saved.at,
    side,
    moves,
    movedIn,
    rating: typeof saved.rating === 'number' ? saved.rating : undefined,
    result: typeof saved.result === 'string' ? pgnResult(saved.result) : undefined,
    from: typeof saved.from === 'string' ? saved.from : undefined,
  };
}
