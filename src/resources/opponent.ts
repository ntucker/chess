import { type Controller, useController } from '@data-client/react';
import { Endpoint } from '@data-client/rest';
import { useEffect } from 'react';

import { useInFront } from '@/context/inFront';
import type { Analysis } from '@/evaluation/evaluation';
import type { GameOpponent } from '@/game/game';
import { describeOpponent, isMaia, type Opponent, opponentEngine } from '@/opponent/opponent';
import { patricia } from '@/patricia/engine';
import { fullStockfish } from '@/stockfish/engine';

import { getAnalysis } from './analysis';
import { getMaiaMove } from './maia';

/**
 * The opponent's move after `line` (UCI moves from the starting position), in
 * UCI. Both engines run on the device, off the main thread.
 *
 * - A rating: the move Maia's network for that rating picks, the way people
 *   rated about that tend to play.
 * - A Patricia step: Patricia's best move within its step's node limit
 *   (`getPatriciaMove`). It needs PatriciaHost mounted.
 * - `stockfish`: Stockfish's best move, the first line of the position's
 *   final analysis (`getAnalysis`), so it plays the move the board's arrow
 *   shows. A position the bar or move labels already searched, or are
 *   searching, costs no new search. It needs StockfishHost mounted.
 * - `stockfish-full`: full Stockfish's best move (`getFullStockfishMove`),
 *   its own search, which the bar and labels don't share. It needs
 *   FullStockfishHost mounted, which downloads it the first time.
 *
 * Maia writes castling as the king taking its rook (`e1h1`), Stockfish as the
 * king's two-square move (`e1g1`); `lineMove` reads both.
 *
 * ```ts
 * const uci = await fetchOpponentMove(ctrl, 1500, ['e2e4']);
 * ```
 */
export async function fetchOpponentMove(
  ctrl: Controller,
  opponent: Opponent,
  line: readonly string[],
): Promise<string> {
  const plays = opponentEngine(opponent);
  switch (plays.engine) {
    case 'maia':
      return ctrl.fetchIfStale(getMaiaMove, plays.rating, line);
    case 'patricia':
      return ctrl.fetchIfStale(getPatriciaMove, plays.nodes, line);
    case 'stockfish':
      return bestMove(await ctrl.fetchIfStale(getAnalysis, 'stockfish', line));
    case 'stockfish-full':
      return ctrl.fetchIfStale(getFullStockfishMove, line);
  }
}

/** The first line's move of an engine's final analysis. */
function bestMove({ lines }: Analysis): string {
  const best = lines[0]?.uci;
  if (!best) throw new Error('The engine found no move');
  return best;
}

/**
 * Full Stockfish's move (UCI) after `line`, the first line of its search
 * (`FULL_SEARCH`). Like Maia's, a position's answer never changes, and a
 * failure goes stale at once so the next ask tries again.
 */
const getFullStockfishMove = new Endpoint(
  async (line: readonly string[]) => bestMove(await fullStockfish.analysis(line)),
  { name: 'getFullStockfishMove', dataExpiryLength: Infinity, errorExpiryLength: 0 },
);

/**
 * Patricia's move (UCI) after `line`, the first line of a search of `nodes`
 * positions. Like Maia's, a position's answer never changes, and a failure
 * goes stale at once so the next ask tries again.
 */
const getPatriciaMove = new Endpoint(
  async (nodes: number, line: readonly string[]) =>
    bestMove(await patricia.analysis(line, { nodes })),
  { name: 'getPatriciaMove', dataExpiryLength: Infinity, errorExpiryLength: 0 },
);

/** Until it is known who plays: asked for a move, it thinks on, and the game asks whoever it turns out to be. */
const NOT_YET_KNOWN: GameOpponent = {
  id: 'not yet known',
  name: '',
  reply: () => new Promise(() => {}),
};

/** `opponent` as the opponent of a game (useGame), or undefined until it is known (`useKnownOpponent`). */
export function gameOpponent(ctrl: Controller, opponent: Opponent | undefined): GameOpponent {
  if (opponent === undefined) return NOT_YET_KNOWN;
  return {
    id: String(opponent),
    name: describeOpponent(opponent).name,
    reply: (line) => fetchOpponentMove(ctrl, opponent, line),
  };
}

/**
 * Starts `opponent`'s engine while the screen is in front (`useInFront`), so
 * it's ready before its first move: Maia loads its worker and network by
 * answering the starting position. No opponent (`undefined`) starts nothing.
 * The other engines start with their hosts (`EnginesWhileNeeded`).
 */
export function useWarmOpponent(opponent: Opponent | undefined) {
  const ctrl = useController();
  const inFront = useInFront();
  // An effect, not useFetch, which fetches during render: the web export
  // pre-renders screens and must not start an engine.
  useEffect(() => {
    if (!inFront || opponent === undefined || !isMaia(opponent)) return;
    // Unawaited, a failure is only stored, and Maia's move asks again
    // (getMaiaMove's failures go stale at once).
    ctrl.fetchIfStale(getMaiaMove, opponent, []);
  }, [ctrl, opponent, inFront]);
}
