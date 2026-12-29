import { type Dispatch, useEffect, useEffectEvent, useMemo } from 'react';

import type { BookLabels } from '@/analysis/quality';
import { useMoveQualities } from '@/analysis/useMoveQualities';
import { useInFront } from '@/context/inFront';
import type { EvaluationEngine } from '@/evaluation/evaluation';

import { failure, type GameAction, type GameOpponent, type GameState } from './game';
import { captures } from './material';
import { analyze, type Color, colorName, moverAt, opposite, replay, toUci } from './replay';

/** The least time the opponent takes to reply, so a fast answer reads as a reply, not a reflex. */
const THINKING_MS = 400;

interface Options {
  /** The player's side; the opponent plays the other. */
  readonly side: Color;
  /** The engine that judges each move for its label. */
  readonly judge: EvaluationEngine;
  /** Each of the game's book moves' label in a lesson (`bookMoves`), never judged. */
  readonly book?: BookLabels;
}

/**
 * A game's state and its dispatch: `useReducer(gameReducer, initialGame)`,
 * held by the screen, so the screen can read the moves before it knows the
 * rest of what `useGame` takes (a lesson is picked by its first move).
 */
export type GameStore = readonly [GameState, Dispatch<GameAction>];

/** The moves up to the board's position in `store`, the same array while they are. */
export function useShownLine([{ moves, ply }]: GameStore) {
  return useMemo(() => moves.slice(0, ply), [moves, ply]);
}

/**
 * A game against `opponent`, or against nobody when it's undefined: its moves
 * and positions, the move on the board, its label, and whether the opponent
 * is thinking. Who the opponent is, is the caller's business.
 *
 * The opponent is asked whenever it's its turn at the latest position and it
 * hasn't failed to answer it, so a new game, a move, a retry, a different
 * opponent or the screen coming to the front all ask without special cases.
 * Each request belongs to the effect that made it: once anything it asked
 * with changes (the moves, the opponent, nobody playing it, the screen going
 * behind), its answer or failure counts for nothing, and the next request
 * is the one that counts.
 */
export function useGame(
  [state, dispatch]: GameStore,
  opponent: GameOpponent | undefined,
  { side, judge, book }: Options,
) {
  const { moves, ply } = state;
  // By the moves alone, so stepping through them doesn't replay the game.
  const plies = useMemo(() => replay(moves), [moves]);
  const latest = analyze(plies[plies.length - 1]);
  // Read before the hooks below: a call on `latest` after a hook stops the
  // React Compiler memoizing it, and an engine update then made new positions.
  const lastColor = colorName(opposite(latest.turn));
  const lastReply = state.playedBy.findLast((_, at) => at < ply && moverAt(at) !== side);
  const atLatest = ply === moves.length;
  const current = atLatest ? latest : analyze(plies[ply]);
  const { qualities, refutations } = useMoveQualities(plies, ply, judge, book);
  const error = failure(state, opponent?.id);
  const thinking = !!opponent && !latest.result && latest.turn !== side && !error;
  const replying = atLatest && thinking;

  /** Asks the opponent about `after`, and answers the game while `wanted()`. */
  const ask = useEffectEvent(async (after: readonly string[], wanted: () => boolean) => {
    if (!opponent) return;
    const answer = { after, opponent: opponent.id };
    let action: GameAction;
    try {
      const [reply] = await Promise.all([
        opponent.reply(after),
        new Promise((resolve) => setTimeout(resolve, THINKING_MS)),
      ]);
      const move = typeof reply === 'string' ? { uci: reply } : reply;
      action = { type: 'reply', name: opponent.name, ...move, ...answer };
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      action = { type: 'failed', error, ...answer };
    }
    if (wanted()) dispatch(action);
  });
  // Behind another screen (`useInFront`) it asks nothing. Coming back to the
  // front while a request is out asks again; Data Client shares the request
  // still running, so the engine searches once.
  const inFront = useInFront();
  useEffect(() => {
    if (!inFront || !thinking) return;
    let ignore = false;
    ask(moves, () => !ignore);
    return () => {
      ignore = true;
    };
  }, [inFront, thinking, moves, opponent?.id]);

  /**
   * Starts again from the starting position, or with `moves` played; the caller picks the side.
   * Outside the object below, the React Compiler keeps it the same function
   * from move to move, so a header given it doesn't redraw on each move.
   */
  const newGame = (moves?: readonly string[]) => dispatch({ type: 'newGame', moves });

  return {
    moves,
    /**
     * Who played the latest move, by name: the opponent that did
     * (`GameState.playedBy`), though the player may have picked another
     * since; else its side, "Black", for a move the player made or the game
     * started with.
     */
    lastMover: state.playedBy.at(-1)?.name ?? lastColor,
    /** Whom the opponent's last move, up to the one shown, was a guess at (`Reply`), by name; undefined where it wasn't one. */
    guessedBy: lastReply?.guessed ? lastReply.name : undefined,
    ply,
    plies,
    current,
    /** Each move's label once it's judged: `qualities[n]` labels `moves[n]`, the move that leads to `plies[n + 1]`. */
    qualities,
    /** The label of the move that led to `current`, once it's judged. */
    quality: qualities[ply - 1],
    /**
     * The reply that punishes the mistake or blunder that led to `current`,
     * when one clearly does (`refutation`), whoever played it: the screen
     * decides whose it shows.
     */
    refutation: refutations[ply - 1],
    /** What each side is up and has taken by the move shown, so it follows the moves stepped through. */
    captures: captures(plies, ply),
    latest,
    atLatest,
    /** Whose move it is in the latest position; none once the game is over. */
    toMove: latest.result ? undefined : latest.turn,
    // While the opponent thinks the player can still go back and try another move.
    // With no opponent, nobody replies: the player moves both sides.
    canMove: !current.result && !replying && (!opponent || current.turn === side),
    /** Whether the player has made a move, so a new game would lose something. */
    started: plies.some((p) => p.move && p.turn !== side),
    thinking,
    /**
     * Whether the opponent is replying while the board shows the latest move.
     * The board follows a reply only from there, so it will move on by itself.
     */
    replying,
    error,
    /** Plays the player's move between two squares on the shown position. */
    move(from: string, to: string) {
      dispatch({ type: 'move', uci: toUci(current, from, to) });
    },
    /** Plays the player's move `uci` on the shown position, promotion included. */
    play(uci: string) {
      dispatch({ type: 'move', uci });
    },
    newGame,
    /** Asks the opponent again about the moves it failed to answer. */
    retry() {
      dispatch({ type: 'retry' });
    },
    goto(target: number) {
      dispatch({ type: 'goto', ply: target });
    },
  };
}

/** A game on a screen: what `useGame` returns. */
export type Game = ReturnType<typeof useGame>;
