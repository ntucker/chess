/**
 * The review page's one reducer: the move shown, the Stockfish row pointed
 * at, the plies visited (for Next moment), the ply the board has rested on,
 * each moment's tries and answers shown, what the board shows at a moment
 * (`retry.ts`), and the learner's side lines off the game. Everything else
 * the page shows is worked out from these, the moves and the analyses in
 * the store (`review.ts`, `order.ts`, `accuracy.ts`).
 */
import type { Uci } from '@/lesson/lesson';
import { startsWith } from '@/lesson/openings';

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
   * answer Show best shows (`answer`). Going to another ply ends it.
   */
  readonly board?: 'retry' | 'try' | 'answer';
  /**
   * The learner's side lines: the moves played on the board off the game,
   * by the game's ply each leaves from. Example: at 3.Bb5, 3.Bc4 Bc5 is
   * `4 => ['f1c4', 'f8c5']`. Each is kept when the board goes back to the
   * game, whose moves the arrows then follow, until another line from the
   * same position replaces it.
   */
  readonly lines: ReadonlyMap<number, readonly Uci[]>;
  /** The side line the board shows in place of the game's; going to any ply, including its `from`, ends it. */
  readonly side?: SideAt;
}

/** A move of a side line (`ReviewScreen.lines`): its `at`th, from 1, of the line leaving from `from`. */
export interface SideAt {
  /** The game's ply the line leaves from: `ReviewScreen.ply` while the board shows it. */
  readonly from: number;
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
  /** Retry: the board goes back one move for a try at the moment shown; none on a side line. */
  | { readonly type: 'retry' }
  /** The learner tries `uci` at the moment shown, and the board shows it. */
  | { readonly type: 'try'; readonly uci: Uci }
  /** Show best: the moment shown shows its answer, on the board too; none on a side line. */
  | { readonly type: 'show answer' }
  /**
   * The learner plays `uci` on the board anywhere but on a retry (where it's a `try`): the game's own move
   * steps on in the game; any other plays on in a side line, or tries it at the
   * game's next move when that is a moment to retry whose answer is still
   * hidden (`hiddenNext`), as after Retry, unless it's the first move of the
   * line kept from there, which goes back onto it. On a try or the answer (`shown`, the
   * move the board shows in place of the game's), the side line starts with that move.
   */
  | {
      readonly type: 'explore';
      readonly uci: Uci;
      readonly shown?: Uci;
      readonly hiddenNext?: boolean;
    }
  /** Shows the `at`th move of the side line from `from`; `goto` its `from` goes back to the game. */
  | ({ readonly type: 'side' } & SideAt);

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
  lines: new Map(),
});

export function reviewReducer(state: ReviewScreen, action: ReviewAction): ReviewScreen {
  switch (action.type) {
    case 'review':
      return action.game === state.game ? state : startReview(action.game, action.ply);
    case 'goto': {
      const ply = Math.max(0, Math.min(action.ply, gameMoves(state.game).length));
      // From a side line, its own ply is the game's position it left.
      if (ply === state.ply && !state.side) return state;
      const { game, visited, tries, shown, lines } = state;
      return {
        game,
        ply,
        visited: visited.has(ply) ? visited : new Set(visited).add(ply),
        tries,
        shown,
        lines,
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
      return state.board === 'retry' || state.side
        ? state
        : { ...state, board: 'retry', pointed: undefined };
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
      if (state.side) return state;
      return {
        ...state,
        shown: state.shown.has(state.ply) ? state.shown : new Set(state.shown).add(state.ply),
        board: 'answer',
        pointed: undefined,
      };
    case 'explore':
      return explore(state, action);
    case 'side': {
      const { from } = action;
      const line = state.lines.get(from);
      if (!line) return state;
      const at = Math.max(1, Math.min(action.at, line.length));
      return state.side?.from === from && state.side.at === at
        ? state
        : onSide(state, { from, at });
    }
  }
}

/** The board on `side`, at its ply; the row pointed at stops previewing over it. */
const onSide = (state: ReviewScreen, side: SideAt): ReviewScreen => ({
  ...state,
  ply: side.from,
  board: undefined,
  side,
  pointed: undefined,
  dwelt: undefined,
});

/**
 * Plays `uci` where the board is: on a side line, after its move shown; on
 * a try or the answer, after the move shown there in place of the game's;
 * in the game, the game's own move steps on; any other is a try at the
 * next moment while its answer is still hidden, and otherwise plays a side
 * line from there. Nothing on a retry, where the move is a try.
 */
function explore(
  state: ReviewScreen,
  { uci, shown, hiddenNext }: Extract<ReviewAction, { type: 'explore' }>,
): ReviewScreen {
  const { side, board, ply, lines } = state;
  if (board === 'retry') return state;
  if (side) return playOn(state, side.from, lines.get(side.from)!.slice(0, side.at), uci);
  if ((board === 'try' || board === 'answer') && shown) return playOn(state, ply - 1, [shown], uci);
  const next = reviewReducer(state, { type: 'goto', ply: ply + 1 });
  if (gameMoves(state.game)[ply] === uci) return next;
  // The first move of the line kept from here goes back onto it; any other is a try.
  if (hiddenNext && lines.get(ply)?.[0] !== uci) {
    const retrying = reviewReducer(next, { type: 'retry' });
    return reviewReducer(retrying, { type: 'try', uci });
  }
  return playOn(state, ply, [], uci);
}

/**
 * Shows `uci` after `before` in the side line from `from`: the line there
 * goes on as it was where it already plays them, and is cut and played on
 * where it doesn't.
 */
function playOn(state: ReviewScreen, from: number, before: readonly Uci[], uci: Uci) {
  const played = [...before, uci];
  const kept = state.lines.get(from);
  const line = kept && startsWith(kept, played) ? kept : played;
  const lines = line === kept ? state.lines : new Map(state.lines).set(from, line);
  return onSide({ ...state, lines }, { from, at: played.length });
}
