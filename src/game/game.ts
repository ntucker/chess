/**
 * The state of a game against an engine (the opponent), as a reducer: the
 * moves and which opponent played each, the move on the board, and the
 * opponent's failure to answer them. Everything else (the positions, whose
 * turn it is, whether the opponent is thinking, each move's label) is worked
 * out from these.
 */
import { lastPosition, lineMove } from './replay';

/** Who a game is against. */
export interface GameOpponent {
  /** Names the opponent, so the game notices when a different one takes over. */
  readonly id: string;
  /** Who the moves it plays are credited to, as the screens name it: "Patricia". */
  readonly name: string;
  /** The opponent's move after `line`, the moves so far. */
  reply(line: readonly string[]): Promise<Reply>;
}

/** An opponent's move (UCI). In a person's place, it says by an id whose move it guesses, or whose couldn't be guessed. */
export type Reply = string | ({ readonly uci: string } & InPlaceOf);

/** Whose place a move was played in. */
export interface InPlaceOf {
  /** Whom it was a guess at. */
  readonly guessed?: string;
  /** Whom the engine played for, with no guess at their move to be had. */
  readonly unguessed?: string;
}

/** Who played a move. */
interface Mover extends InPlaceOf {
  /** The opponent's name (`GameOpponent.name`). */
  readonly name: string;
}

export interface GameState {
  /**
   * Every move played so far, in UCI. A new array whenever they change, so it
   * names the request for them: only a new game (no moves) or a move played
   * (the last, even when it is the move that was there before) makes one.
   */
  readonly moves: readonly string[];
  /**
   * Which opponent played each of `moves`, whichever side:
   * `playedBy[n]` played `moves[n]`. Undefined for a
   * move no opponent answered with: the player's, or one the game started
   * having played. The opponent can change mid-game, so a move keeps the
   * name of the one that played it.
   */
  readonly playedBy: readonly (Mover | undefined)[];
  /** How many of `moves` the board shows: `moves.length` is the latest. */
  readonly ply: number;
  /** The opponent (by id) didn't answer `moves`. Any change to `moves` clears it. */
  readonly failed?: { readonly opponent: string; readonly error: Error };
}

/**
 * An answer from the opponent to the moves it was asked about. It counts only
 * while those are still the game's moves: the same array, so a later move or
 * a new game, even one from the same position, makes it count for nothing.
 * `useGame` drops an answer no longer wanted before it gets here; this check
 * covers one that lands after a move but before React has re-rendered.
 */
interface Answer {
  readonly after: readonly string[];
  readonly opponent: string;
}

export type GameAction =
  /** A new game from the starting position, or having played `moves`. */
  | { readonly type: 'newGame'; readonly moves?: readonly string[] }
  /** A game as it was left. A failure to answer it doesn't count: the opponent is asked again. */
  | { readonly type: 'resume'; readonly game: GameState }
  /** A move from the shown position; moves after it are dropped. */
  | { readonly type: 'move'; readonly uci: string }
  /** The opponent's move. */
  | ({ readonly type: 'reply'; readonly uci: string } & Mover & Answer)
  | ({ readonly type: 'failed'; readonly error: Error } & Answer)
  /** Asks the opponent that failed again. */
  | { readonly type: 'retry' }
  | { readonly type: 'goto'; readonly ply: number };

/**
 * A game that has played `moves`, showing the latest, or the position after
 * the first `ply` of them: `useReducer(gameReducer, moves, startGame)`.
 */
export const startGame = (moves: readonly string[], ply = moves.length): GameState => ({
  moves,
  playedBy: moves.map(() => undefined),
  ply: clampPly(ply, moves),
});

/** `ply` within `moves`: from the start to after the last. */
export const clampPly = (ply: number, moves: readonly string[]) =>
  Math.max(0, Math.min(ply, moves.length));

export const initialGame = startGame([]);

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'newGame':
      return startGame(action.moves ?? []);
    case 'move': {
      const before = state.moves.slice(0, state.ply);
      const uci = lineMove(lastPosition(before).fen, action.uci);
      if (!uci) return state;
      const moves = [...before, uci];
      return {
        moves,
        playedBy: [...state.playedBy.slice(0, state.ply), undefined],
        ply: moves.length,
      };
    }
    case 'reply': {
      if (action.after !== state.moves) return state;
      const uci = lineMove(lastPosition(state.moves).fen, action.uci);
      if (!uci) {
        const error = new Error(`The opponent answered with an illegal move: ${action.uci}`);
        return { ...state, failed: { opponent: action.opponent, error } };
      }
      const moves = [...state.moves, uci];
      return {
        moves,
        playedBy: [
          ...state.playedBy,
          { name: action.name, guessed: action.guessed, unguessed: action.unguessed },
        ],
        // Follow the reply only if the player was looking at the latest move.
        ply: state.ply === state.moves.length ? moves.length : state.ply,
      };
    }
    case 'failed':
      if (action.after !== state.moves) return state;
      return { ...state, failed: { opponent: action.opponent, error: action.error } };
    case 'retry':
      return unfailed(state);
    case 'resume':
      return unfailed(action.game);
    case 'goto':
      return { ...state, ply: clampPly(action.ply, state.moves) };
  }
}

function unfailed(state: GameState): GameState {
  const { failed, ...rest } = state;
  return failed ? rest : state;
}

/**
 * The failure `opponent` (by id) left on the latest moves, if any. A failure
 * by an opponent since replaced doesn't count, so the new one is asked.
 */
export function failure({ failed }: GameState, opponent: string | undefined) {
  return failed && failed.opponent === opponent ? failed.error : undefined;
}
