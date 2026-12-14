/**
 * The review page's one reducer: the move shown, the Stockfish row pointed
 * at, the plies visited (for Next moment), the ply the board has rested on,
 * each moment's tries and answers shown, what the board shows at a
 * moment (`retry.ts`), and the learner's side line off the game. Everything else the page shows is worked out from these, the moves
 * and the analyses in the store (`review.ts`, `order.ts`, `accuracy.ts`).
 */
import type { Uci } from '@/lesson/lesson';

export interface ReviewScreen {
  /** The game reviewed: the learner's side and the moves, as `reviewedGame` writes them. */
  readonly game: string;
  /** The position shown, `plies[ply]`; 0, before any move, is the summary. */
  readonly ply: number;
  /** The move of the Stockfish row pointed at, previewed on the board. */
  readonly pointed?: Uci;
  /** Every ply the board has shown, so Next moment skips the moments seen. */
  readonly visited: ReadonlySet<number>;
  /**
   * `ply` once the board has rested on it about a second (`DWELL_MS`): its
   * move's positions are searched next if it isn't judged yet (`nextSearch`).
   * Stepping on clears it, so stepping through doesn't restart the search.
   */
  readonly dwelt?: number;
  /** The learner's tries at each moment, by its ply, oldest first: coming back shows them. */
  readonly tries: ReadonlyMap<number, readonly Uci[]>;
  /** The moments whose answer Show best has shown, by ply. */
  readonly shown: ReadonlySet<number>;
  /**
   * What the board shows at the moment at `ply` in place of its move: the
   * position before it, for a try (`retry`); the latest try (`try`); or the
   * answer Show best shows (`answer`). Or, at any ply, the side line
   * (`side`). Going to another ply ends it, and so does going to the side
   * line's own ply.
   */
  readonly board?: 'retry' | 'try' | 'answer' | 'side';
  /**
   * The moves the learner played on the board off the game. Kept when the
   * board goes back to the game, whose moves the arrows then follow, until
   * a move off the game starts another.
   */
  readonly side?: SideLine;
}

/**
 * A line off the game: from the game's position at `from`, `moves` in
 * place of the game's. Example: at 3.Bb5 a learner playing 3.Bc4 Bc5
 * makes `{ from: 4, moves: ['f1c4', 'f8c5'], at: 2 }`.
 */
export interface SideLine {
  /** The game's ply it leaves from: `ReviewScreen.ply` while the board shows it. */
  readonly from: number;
  readonly moves: readonly Uci[];
  /** How many of its moves the board shows while on it, from 1. */
  readonly at: number;
}

export type ReviewAction =
  /** Starts the review afresh if `game` is another game than the one reviewed. */
  | { readonly type: 'review'; readonly game: string; readonly ply?: number }
  /** Shows `plies[ply]`, or the end it's past: the arrow keys step past either end. */
  | { readonly type: 'goto'; readonly ply: number }
  /** Points at the row of `uci`, or at none. */
  | { readonly type: 'point'; readonly uci?: Uci }
  /** The board has shown `ply` for `DWELL_MS`. */
  | { readonly type: 'dwell'; readonly ply: number }
  /** Retry: the board goes back one move for a try at the moment shown. */
  | { readonly type: 'retry' }
  /** The learner tries `uci` at the moment shown, and the board shows it. */
  | { readonly type: 'try'; readonly uci: Uci }
  /** Show best: the moment shown shows its answer, on the board too. */
  | { readonly type: 'show answer' }
  /**
   * The learner plays `uci` on the board, off a retry: the game's own move
   * steps on in the game; any other plays on in a side line. On a try or the
   * answer (`shown`, the move the board shows in place of the game's), the
   * side line starts with that move.
   */
  | { readonly type: 'explore'; readonly uci: Uci; readonly shown?: Uci }
  /** Shows the side line's `at`th move; 0 goes back to the game's position it left. */
  | { readonly type: 'side'; readonly at: number };

/** How long the board rests on a move before its positions go next. */
export const DWELL_MS = 1000;

/** Names the game the learner playing `learner` played as `moves`, for `ReviewScreen.game`. */
export const reviewedGame = (learner: string, moves: readonly Uci[]) =>
  `${learner} ${moves.join(' ')}`;

/** The moves of a game `reviewedGame` names: its words after the learner's side. */
const gameMoves = (game: string) => game.split(' ').filter(Boolean).slice(1);

/**
 * `game`'s review with nothing tried, at its start (the summary, before any
 * move) with nothing visited, or at `ply`, which counts as visited.
 */
export const startReview = (game: string, ply = 0): ReviewScreen => ({
  game,
  ply,
  visited: new Set(ply ? [ply] : []),
  tries: new Map(),
  shown: new Set(),
});

export function reviewReducer(state: ReviewScreen, action: ReviewAction): ReviewScreen {
  switch (action.type) {
    case 'review':
      return action.game === state.game ? state : startReview(action.game, action.ply);
    case 'goto': {
      const ply = Math.max(0, Math.min(action.ply, gameMoves(state.game).length));
      // From the side line, its own ply is the game's position it left.
      if (ply === state.ply && state.board !== 'side') return state;
      const { game, visited, tries, shown, side } = state;
      return {
        game,
        ply,
        visited: visited.has(ply) ? visited : new Set(visited).add(ply),
        tries,
        shown,
        side,
      };
    }
    case 'point':
      return action.uci === state.pointed ? state : { ...state, pointed: action.uci };
    case 'dwell':
      return action.ply !== state.ply || state.dwelt === action.ply
        ? state
        : { ...state, dwelt: action.ply };
    // Each of these changes the board, so the row pointed at stops previewing over it.
    case 'retry':
      return state.board === 'retry' ? state : { ...state, board: 'retry', pointed: undefined };
    case 'try': {
      // A try is played only on the board put back for one.
      if (state.board !== 'retry') return state;
      const tried = state.tries.get(state.ply) ?? [];
      return {
        ...state,
        tries: new Map(state.tries).set(state.ply, [...tried, action.uci]),
        board: 'try',
        pointed: undefined,
      };
    }
    case 'show answer':
      return {
        ...state,
        shown: state.shown.has(state.ply) ? state.shown : new Set(state.shown).add(state.ply),
        board: 'answer',
        pointed: undefined,
      };
    case 'explore':
      return explore(state, action.uci, action.shown);
    case 'side': {
      const { side } = state;
      if (!side) return state;
      if (action.at <= 0) return reviewReducer(state, { type: 'goto', ply: side.from });
      const at = Math.min(action.at, side.moves.length);
      return state.board === 'side' && at === side.at ? state : onSide(state, { ...side, at });
    }
  }
}

/** The board on `side`, at its ply; the row pointed at stops previewing over it. */
const onSide = (state: ReviewScreen, side: SideLine): ReviewScreen => ({
  ...state,
  ply: side.from,
  board: 'side',
  side,
  pointed: undefined,
  dwelt: undefined,
});

/**
 * Plays `uci` where the board is: on the side line, its next move goes on
 * along it, and any other cuts it there and plays on; on a try or the
 * answer, a side line starts with the move shown; in the game, the game's
 * move steps on, the side line's first move (where it left) goes back onto
 * it, and any other starts a new one.
 */
function explore(state: ReviewScreen, uci: Uci, shown?: Uci): ReviewScreen {
  const { side, board, ply } = state;
  if (board === 'side' && side) {
    const moves = side.moves[side.at] === uci ? side.moves : [...side.moves.slice(0, side.at), uci];
    return onSide(state, { ...side, moves, at: side.at + 1 });
  }
  if (board === 'retry') return state;
  if ((board === 'try' || board === 'answer') && shown) {
    return onSide(state, { from: ply - 1, moves: [shown, uci], at: 2 });
  }
  if (gameMoves(state.game)[ply] === uci)
    return reviewReducer(state, { type: 'goto', ply: ply + 1 });
  if (side?.from === ply && side.moves[0] === uci) return onSide(state, { ...side, at: 1 });
  return onSide(state, { from: ply, moves: [uci], at: 1 });
}
