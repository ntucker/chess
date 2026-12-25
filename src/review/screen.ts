/**
 * The review page's one reducer: the move shown, the Stockfish row pointed
 * at, the guide list whose rare rows show, the plies visited (for Next
 * moment), the ply the board has rested on, each moment's tries and answers
 * shown, what the board shows at a moment
 * (`retry.ts`), and the learner's side lines off the game. Everything else
 * the page shows is worked out from these, the moves and the analyses in
 * the store (`shown.ts`), as is the next position to search (`order.ts`).
 */
import { clampPly } from '@/game/game';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { startsWith } from '@/lesson/openings';

export interface ReviewScreen {
  /** The game reviewed: the learner's side and the moves, as `reviewedGame` writes them. */
  readonly game: string;
  /** The position shown, `plies[ply]`; 0, before any move, is the summary. */
  readonly ply: number;
  /** The move of the Stockfish row pointed at, previewed on the board. */
  readonly pointed?: Uci;
  /**
   * The position whose guide list shows its rare rows (`Guidance.rare`).
   * Going to any move ends it, so each move's list starts with them hidden,
   * as the lesson's does.
   */
  readonly rareAt?: PositionKey;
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
   * What the board shows at `ply` in place of the game: at the moment there,
   * the position before its move, for a try (`retry`); the latest try
   * (`try`); or the answer Show best shows (`answer`). Or the `side`th move,
   * from 1, of the side line from `ply` (`lines`). Going to any ply ends it,
   * `ply` itself too from a side line.
   */
  readonly board?: 'retry' | 'try' | 'answer' | { readonly side: number };
  /**
   * The learner's side lines: the moves played on the board off the game,
   * by the game's ply each leaves from. Example: at 3.Bb5, 3.Bc4 Bc5 is
   * `4 => ['f1c4', 'f8c5']`. Each is kept when the board goes back to the
   * game, whose moves the arrows then follow, until another line from the
   * same position replaces it.
   */
  readonly lines: ReadonlyMap<number, readonly Uci[]>;
}

/** Which move, from 1, of the side line from `ply` the board shows, when it shows one. */
export const sideAt = ({ board }: Pick<ReviewScreen, 'board'>) =>
  typeof board === 'object' ? board.side : undefined;

/**
 * The side line the review offers, its moves off the game's position at `ply`: the one the board
 * shows, or the one kept from the game's position shown, where the learner can go back onto it.
 */
export const offeredLine = (screen: Pick<ReviewScreen, 'ply' | 'board' | 'lines'>) =>
  !screen.board || sideAt(screen) !== undefined ? screen.lines.get(screen.ply) : undefined;

export type ReviewAction =
  /** Starts the review afresh if `game` is another game than the one reviewed. */
  | { readonly type: 'review'; readonly game: string; readonly ply?: number }
  /** Shows `plies[ply]`, or the end it's past: the arrow keys step past either end. */
  | { readonly type: 'goto'; readonly ply: number }
  /** Points at the row of `uci`, or at none. */
  | { readonly type: 'point'; readonly uci?: Uci }
  /** Shows the rare rows of the guide list at `at`, or hides them. */
  | { readonly type: 'rare'; readonly at?: PositionKey }
  /** The board has shown `ply` for `DWELL_MS`. */
  | { readonly type: 'dwell'; readonly ply: number }
  /** Retry: the board goes back one move for a try at the moment shown; from a side line, the game's moment at `ply`. */
  | { readonly type: 'retry' }
  /** The learner tries `uci` at the moment shown, and the board shows it. */
  | { readonly type: 'try'; readonly uci: Uci }
  /** Show best: the moment shown shows its answer, on the board too. */
  | { readonly type: 'show answer' }
  /**
   * The learner plays `uci` on the board anywhere but on a retry (where it's a `try`): the game's own move
   * (`dropPlays`) steps on in the game; any other plays on in a side line, or tries it at the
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
  /**
   * The learner plays `uci` in place of the move the board shows, as `explore` plays it from one
   * move back: the game's, a try's or the answer's, or the side line's. Example: at 9.O-O, the
   * queen dragged to b3 plays 9.Qb3 as a side line. On a retry it's a try.
   */
  | { readonly type: 'instead'; readonly uci: Uci; readonly hiddenNext?: boolean }
  /** Shows the `at`th move of the side line from `ply`; `goto` `ply` goes back to the game. */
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
  lines: new Map(),
});

export function reviewReducer(state: ReviewScreen, action: ReviewAction): ReviewScreen {
  switch (action.type) {
    case 'review':
      return action.game === state.game ? state : startReview(action.game, action.ply);
    case 'goto': {
      const ply = clampPly(action.ply, gameMoves(state.game));
      // From a side line, its own ply is the game's position it left.
      if (ply === state.ply && sideAt(state) === undefined) return state;
      const { visited } = state;
      return {
        ...inGame(state, ply),
        visited: visited.has(ply) ? visited : new Set(visited).add(ply),
      };
    }
    case 'point':
      return action.uci === state.pointed ? state : { ...state, pointed: action.uci };
    case 'rare':
      return action.at === state.rareAt ? state : { ...state, rareAt: action.at };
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
      return explore(state, action);
    case 'instead': {
      if (state.board === 'retry') return reviewReducer(state, { type: 'try', uci: action.uci });
      // The game's own move, in place of itself, leaves the board where it is.
      if (!state.board && dropPlays(action.uci, gameMoves(state.game)[state.ply - 1])) return state;
      const back = oneBack(state);
      return back ? explore(back, action) : state;
    }
    case 'side': {
      const line = state.lines.get(state.ply);
      if (!line) return state;
      const at = Math.max(1, Math.min(action.at, line.length));
      return sideAt(state) === at ? state : onSide(state, state.ply, at);
    }
  }
}

/** The game's position at `ply`, with nothing in its place, keeping what the learner has played. */
const inGame = (
  { game, visited, tries, shown, lines }: ReviewScreen,
  ply: number,
): ReviewScreen => ({
  game,
  ply,
  visited,
  tries,
  shown,
  lines,
});

/**
 * The board one move back from the move it shows, where `explore` plays the move in its place:
 * the side line's move before, or the game's position it left; else the game's position before
 * `ply`. None before the game's first move.
 */
function oneBack(state: ReviewScreen) {
  const at = sideAt(state);
  if (at !== undefined && at > 1) return onSide(state, state.ply, at - 1);
  const ply = gameBack(state);
  return ply === undefined ? undefined : inGame(state, ply);
}

/**
 * The game's ply one move back from the board's move, where an `instead` plays from and whose next
 * move may be a moment still hidden: `ply - 1` in the game, or on a try or answer; `ply`, the
 * position the side line left, on its first move; none further along a side line (`oneBack`
 * steps back along it) or before the game's first move.
 */
export function gameBack(state: Pick<ReviewScreen, 'ply' | 'board'>) {
  const at = sideAt(state);
  if (at !== undefined) return at === 1 ? state.ply : undefined;
  return state.ply > 0 ? state.ply - 1 : undefined;
}

/** The board on the `at`th move of the side line from `from`, with nothing else in its place (`inGame`). */
const onSide = (state: ReviewScreen, from: number, at: number): ReviewScreen => ({
  ...inGame(state, from),
  board: { side: at },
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
  { uci, shown, hiddenNext }: Omit<Extract<ReviewAction, { type: 'explore' }>, 'type'>,
): ReviewScreen {
  const { board, ply, lines } = state;
  const at = sideAt(state);
  if (board === 'retry') return state;
  if (at !== undefined) return playOn(state, ply, lines.get(ply)!.slice(0, at), uci);
  if ((board === 'try' || board === 'answer') && shown) return playOn(state, ply - 1, [shown], uci);
  const next = reviewReducer(state, { type: 'goto', ply: ply + 1 });
  if (dropPlays(uci, gameMoves(state.game)[ply])) return next;
  // The first move of the line kept from here goes back onto it; any other is a try.
  if (hiddenNext && !dropPlays(uci, lines.get(ply)?.[0])) {
    const retrying = reviewReducer(next, { type: 'retry' });
    return reviewReducer(retrying, { type: 'try', uci });
  }
  return playOn(state, ply, [], uci);
}

/**
 * Whether the move `uci` dropped on the board plays `move`: the same squares, since the
 * board promotes only to a queen and so stands for any promotion there.
 */
const dropPlays = (uci: Uci, move: Uci | undefined) => move?.slice(0, 4) === uci.slice(0, 4);

/**
 * Shows `uci` after `before` in the side line from `from`: the line there
 * goes on as it was where it already plays them, and is cut and played on
 * where it doesn't.
 */
function playOn(state: ReviewScreen, from: number, before: readonly Uci[], uci: Uci) {
  const kept = state.lines.get(from);
  const keptMove = kept && startsWith(kept, before) ? kept[before.length] : undefined;
  // On the kept line, the board's queen plays its move there, whatever that promotes to.
  const played = [...before, keptMove && dropPlays(uci, keptMove) ? keptMove : uci];
  const line = kept && startsWith(kept, played) ? kept : played;
  const lines = line === kept ? state.lines : new Map(state.lines).set(from, line);
  return onSide({ ...state, lines }, from, played.length);
}
