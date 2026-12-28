import { oneOf } from '@/context/storage';
import { MAIA_RATINGS, type MaiaRating } from '@/maia/ratings';
import { FULL_STOCKFISH_MB } from '@/stockfish/fullFiles';

/**
 * Who the learner plays against, as one ladder of difficulty: Maia at a
 * rating, 1100 to 1900, playing the way people of that rating do; then
 * Patricia (src/patricia), an aggressive engine, held below its full
 * strength by how far it may look, then at full strength; then Stockfish
 * above them all, playing the move it judges best:
 * lite, which ships with the app, and full Stockfish, its large network,
 * which downloads once when first picked (src/stockfish/full.ts).
 */
export type Opponent = MaiaRating | PatriciaOpponent | StockfishOpponent;

/** Patricia's steps, easiest first (`PATRICIA_STEPS`). */
const PATRICIA_OPPONENTS = ['patricia-2k', 'patricia-8k', 'patricia-64k', 'patricia-full'] as const;
export type PatriciaOpponent = (typeof PATRICIA_OPPONENTS)[number];

/** The Stockfish steps at the top of the ladder, easiest first. */
const STOCKFISH_OPPONENTS = ['stockfish', 'stockfish-full'] as const;
type StockfishOpponent = (typeof STOCKFISH_OPPONENTS)[number];

/** Every opponent, easiest first. */
export const OPPONENTS: readonly Opponent[] = [
  ...MAIA_RATINGS,
  ...PATRICIA_OPPONENTS,
  ...STOCKFISH_OPPONENTS,
];

/**
 * Steps saved under an id they no longer have, by the id they have now:
 * Patricia's were named for their ratings until those were measured (#292),
 * and these are the meanings those ids had then.
 */
const RENAMED_OPPONENTS: Readonly<Record<string, Opponent>> = {
  'patricia-expert': 'patricia-8k',
  'patricia-master': 'patricia-64k',
};

/** The opponent `saved` names, under the id it has now, if it names one. */
export const savedOpponent = (saved: unknown): Opponent | undefined =>
  typeof saved === 'string' && Object.hasOwn(RENAMED_OPPONENTS, saved)
    ? RENAMED_OPPONENTS[saved]
    : oneOf(OPPONENTS, saved);

/** Whether `opponent` is Maia, whose step is the rating of the players it learned from. */
export const isMaia = (opponent: Opponent): opponent is MaiaRating => typeof opponent === 'number';

/** Whether `opponent` is one of Patricia's steps. */
const isPatricia = (opponent: Opponent): opponent is PatriciaOpponent =>
  (PATRICIA_OPPONENTS as readonly Opponent[]).includes(opponent);

/**
 * How many positions each Patricia step searches per move, and the rating
 * it plays at on engine lists' scale (`humanRating` converts it). Each step
 * is named for its limit, which is what it is: a remeasured rating keeps
 * its name. The limits are Patricia's own: no handicap picks a worse move,
 * it only looks less far. Measured 2026-12-02 with scripts/patricia/rate.ts:
 * native Patricia searching as the app does, 200 games per step against
 * Stockfish's `UCI_Elo` at 60+0.6s; 95% intervals 2,000 nodes 1966-2060,
 * 8,000 2420-2509, 64,000 2842-2919, 500,000 3026-3113. 1,000 and 4,000
 * nodes measured 1908 and 2327, too near their neighbors to be steps.
 */
export const PATRICIA_STEPS: Record<PatriciaOpponent, { nodes: number; engineRating: number }> = {
  'patricia-2k': { nodes: 2_000, engineRating: 2013 },
  'patricia-8k': { nodes: 8_000, engineRating: 2465 },
  'patricia-64k': { nodes: 64_000, engineRating: 2881 },
  'patricia-full': { nodes: 500_000, engineRating: 3067 },
};

/** The engine that plays an opponent, with what the opponent's step sets on it. */
export type OpponentEngine =
  | { readonly engine: 'maia'; readonly rating: MaiaRating }
  | { readonly engine: 'patricia'; readonly nodes: number }
  | { readonly engine: StockfishOpponent };

/** The engine that plays `opponent`. Where only Maia matters, `isMaia` answers too. */
export function opponentEngine(opponent: Opponent): OpponentEngine {
  if (isMaia(opponent)) return { engine: 'maia', rating: opponent };
  if (isPatricia(opponent)) return { engine: 'patricia', nodes: PATRICIA_STEPS[opponent].nodes };
  return { engine: opponent };
}

/**
 * A rating on engine lists' scale (CCRL, and Stockfish's `UCI_Elo`) on
 * Maia's human scale, by the common fit human ≈ 0.7 × engine + 840: engine
 * ratings run far above human ones this high.
 */
export const humanRating = (engine: number) => 0.7 * engine + 840;

/** An engine-list rating as the ladder shows it: on Maia's scale, rounded to `precision`, as far as it was measured. */
const ladderRating = (engine: number, precision: number) =>
  Math.round(humanRating(engine) / precision) * precision;

/** The landmarks on the ladder, named for who plays there. */
const PRESETS: Partial<Record<Opponent, string>> = {
  1100: 'Beginner',
  1500: 'Club',
  1900: 'Advanced',
  'patricia-2k': 'Expert',
  'patricia-8k': 'Master',
  'patricia-64k': 'Grandmaster',
  'patricia-full': 'Attacker',
  stockfish: 'Best move',
  'stockfish-full': 'Full strength',
};

/** The steps the learner picks from, easiest first: the landmarks. */
export const OPPONENT_PRESETS: readonly Opponent[] = OPPONENTS.filter(
  (opponent) => PRESETS[opponent] !== undefined,
);

/**
 * How `opponent` is shown: its engine's name, its step on the difficulty
 * ladder, the words that lead up to that step on its name plate ("Plays like
 * a" 1500), a landmark's name if it is one, one sentence on how it plays,
 * and its rating: Maia's is the one it was trained on; Patricia's and
 * Stockfish's are estimated (`estimated`), measured against engines and
 * converted to Maia's scale (`humanRating`). `ratedName` when its step's
 * name already says its rating.
 */
export function describeOpponent(opponent: Opponent) {
  const preset = PRESETS[opponent];
  if (isMaia(opponent))
    return {
      name: 'Maia',
      level: String(opponent),
      lead: 'Plays like a',
      preset,
      rating: opponent,
      estimated: false,
      ratedName: true,
      style: `Maia plays the way people rated about ${opponent} do.`,
    };
  if (isPatricia(opponent)) {
    // To 50: the matches measure it to about ±45.
    const rating = ladderRating(PATRICIA_STEPS[opponent].engineRating, 50);
    const full = opponent === 'patricia-full';
    return {
      name: 'Patricia',
      level: full ? 'Full Patricia' : `Patricia ${rating}`,
      lead: 'Plays like',
      preset,
      rating,
      estimated: true,
      ratedName: !full,
      style: full
        ? 'Patricia at full strength: an attacking, sacrificing alternative to Stockfish.'
        : 'Patricia attacks and sacrifices, but looks fewer moves ahead than at full strength.',
    };
  }
  return {
    name: 'Stockfish',
    lead: 'Plays like',
    preset,
    estimated: true,
    ratedName: false,
    level: STOCKFISH[opponent].level,
    style: STOCKFISH[opponent].style,
    // To 100: its measurement is rougher.
    rating: ladderRating(STOCKFISH[opponent].engineRating, 100),
  };
}

/**
 * How each Stockfish step differs from the other, with its rating estimated
 * on engine lists' scale. Measured 2026-11-21 with the app's own searches
 * (lite: 2M nodes; full: 1M nodes): lite beat Stockfish's `UCI_Elo 3190`
 * (60+0.6s) 10 of 11 games, so about 3400 once wasm's slower clock is
 * allowed for; full scored 20.5 of 34 against lite (about +70). Treat them
 * as rough: no person plays either.
 */
const STOCKFISH: Record<StockfishOpponent, { level: string; style: string; engineRating: number }> =
  {
    stockfish: {
      level: 'Stockfish',
      engineRating: 3400,
      style: 'Stockfish plays the move it judges best.',
    },
    'stockfish-full': {
      level: 'Full Stockfish',
      engineRating: 3470,
      style: `Stockfish's full network, stronger still: a one-time ${FULL_STOCKFISH_MB} MB download.`,
    },
  };
