import { createUciEngine, type SearchBudget } from '@/engine/uciEngine';

/**
 * The app's search: three moves (its lines past the guide, and every move's
 * label), and 2,000,000 positions before it settles, about depth 19 (17 to
 * 22): 3.3 s in Node, 5 to 6 s on a recent phone. A node limit, never a time
 * limit, so every device settles on the same lines. Measured on 50 lesson
 * positions against a 5,000,000-node search: the first line's score is off
 * by 0.08 pawns on average (0.12 at 1,000,000; 0.20 for the 100,000-node
 * single-line search this replaced). The bar and lines show each depth as
 * it finishes, so they read well long before this: the first line's score
 * stops moving after about 0.5 s for half the positions.
 */
export const APP_SEARCH: SearchBudget = { ranks: 3, nodes: 2_000_000 };

/**
 * How many positions lite's early look at only some moves visits
 * (`MovesSearch`): half of `APP_SEARCH`'s, since where each move leads is
 * searched in full after it. Of 71 moves in 34 lesson positions, 7 got
 * another label then; with all of `APP_SEARCH`'s, 6 did.
 */
export const MOVES_NODES = APP_SEARCH.nodes / 2;

/**
 * `ranks` where a search must rank more moves than the app's (`APP_SEARCH`),
 * as a search of its own (`WatchOptions.ranks`); undefined where the app's
 * own ranks enough.
 */
export const widerRanks = (ranks: number | undefined) =>
  ranks !== undefined && ranks > APP_SEARCH.ranks ? ranks : undefined;

/**
 * Full Stockfish's search, for the opponent's move alone: one move, and
 * 1,000,000 positions. Its large network visits positions about 1.8 times
 * slower than lite's, so this takes about as long as `APP_SEARCH` (3.4 s
 * against 3.9 s in Node), and it doesn't keep the learner waiting longer
 * than the `stockfish` opponent does.
 */
const FULL_SEARCH: SearchBudget = { ranks: 1, nodes: 1_000_000 };

/**
 * Stockfish 19 lite: the evaluation bar, the best-move arrow, the lines past
 * a lesson's guide, every move label, and the `stockfish` opponent, all at the
 * app's budget (`APP_SEARCH`).
 */
export const liteStockfish = createUciEngine('Stockfish', APP_SEARCH);

/** Full Stockfish 19, its large network: only the `stockfish-full` opponent (`FULL_SEARCH`). */
export const fullStockfish = createUciEngine('Full Stockfish', FULL_SEARCH);
