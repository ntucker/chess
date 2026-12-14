import { type Controller, type State, useController } from '@data-client/react';
import { useNeedsStockfish } from '@/engine/demand';
import type { PgnResult } from '@/game/origin';
import { useEffect, useMemo, useReducer } from 'react';

import type { BookLabel } from '@/analysis/quality';
import { useHeldState } from '@/context/inFront';
import { finalOnly } from '@/evaluation/evaluation';
import { clampPly } from '@/game/game';
import { captures } from '@/game/material';
import { analyze, type Color, legalMoveCountAt, type Ply, replay } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { bookMoves } from '@/lesson/select';
import { analysisError, getAnalysis, storedAnalyses, useSearch } from '@/resources/analysis';

import { gameAccuracy } from './accuracy';
import { nextSearch, sideSearch } from './order';
import { movesGivenUp } from './refine';
import { compareMove } from './comparison';
import { guideAt, momentAt } from './retry';
import {
  labelPositions,
  leftGuide,
  lostPosition,
  moments,
  nextMoment,
  reviewMoves,
  tally,
} from './review';
import { DWELL_MS, type ReviewScreen, reviewedGame, reviewReducer, startReview } from './screen';

/** The review judges with Stockfish lite whatever the settings say, as lessons do. */
export const REVIEW_ENGINE = 'stockfish';

/** No guide moves to judge tries by, the same each render, like `NO_VERDICTS` in src/lesson/guidance.ts. */
const NO_BOOK: ReadonlyMap<Uci, BookLabel> = new Map();

/** What the review is of. */
interface ReviewOf {
  /** The game's moves, from the starting position. */
  readonly moves: readonly Uci[];
  /** The learner's side: their moves are the moments, and the board shows it at the bottom. */
  readonly learner: Color;
  /** The lesson the game was played in: its guide's moves are book, never searched. */
  readonly lesson?: Lesson;
  /** The move the review opens at, as a shared link names it; the start without one. */
  readonly opensAt?: number;
  /**
   * How a game played elsewhere ended, when its board doesn't show it. The
   * review hands it back as is, so the headline (`summaryHeadline`) reads it
   * with the rest of the game.
   */
  readonly ended?: PgnResult;
}

/**
 * A game reviewed move by move: each move's label as Stockfish's analyses
 * arrive, the learner's moments, each side's tally and accuracy, and the
 * page's own state (`screen.ts`). It asks Stockfish lite for one position at
 * a time, the one `nextSearch` picks; as each analysis lands the pick moves
 * on by itself. Stepping through the moves leaves the search alone, unless
 * the board rests about a second on a move not judged yet. Behind another
 * screen it asks for nothing, and goes on from the store once back.
 *
 * ```ts
 * const review = useReview({ moves, learner: 'black', lesson });
 * ```
 */
export function useReview({ moves, learner, lesson, opensAt, ended }: ReviewOf) {
  const ctrl = useController();
  const state = useHeldState();
  useNeedsStockfish();
  const game = reviewedGame(learner, moves);
  const startPly = clampPly(opensAt ?? 0, moves);
  const [stored, dispatch] = useReducer(reviewReducer, game, (first) =>
    startReview(first, startPly),
  );
  // Another game on the same page starts its review afresh. React renders
  // again at once with the new state, but this pass runs on, so it reads
  // the fresh review too rather than a ply the new game may not have.
  if (stored.game !== game) dispatch({ type: 'review', game, ply: startPly });
  const screen = stored.game === game ? stored : startReview(game, startPly);
  const { ply, dwelt } = screen;
  // Onto or off a side line, the board rests on its ply afresh: stepping onto one clears the rest.
  const onLine = screen.side !== undefined;
  useEffect(() => {
    const timer = setTimeout(() => dispatch({ type: 'dwell', ply }), DWELL_MS);
    return () => clearTimeout(timer);
  }, [ply, onLine]);

  // Kept by hand: the compiler doesn't keep `plies` past `useSearch`, and what each move gives
  // up (a search of every capture) and each position's legal moves should be worked out once a
  // game, not each render.
  const plies = useMemo(() => replay(moves), [moves]);
  const givenUp = useMemo(() => movesGivenUp(plies), [plies]);
  const legal = useMemo(() => legalCounts(plies), [plies]);
  // The side line offered: the one the board shows, or the one from the game's position shown.
  const sideFrom = screen.side?.from ?? (!screen.board && screen.lines.has(ply) ? ply : undefined);
  const sideGame = useSideGame(
    moves,
    sideFrom,
    sideFrom === undefined ? undefined : screen.lines.get(sideFrom),
  );

  const store = { ctrl, state };
  const played = judgeLine(store, lesson, { line: moves, plies, givenUp, legal });
  const { lines, book, analyses, final, failed, judged } = played;
  const leftAt = lesson && leftGuide(lesson, moves, learner, book);
  // The board's ply after each moment's move.
  const shownMoments = moments(judged, learner, leftAt).map((move) => move + 1);

  /** The game's moment at `at`, as the board shows it with nothing tried there yet. */
  const gameMoment = (at: number) =>
    momentOf({ ...screen, ply: at, board: undefined, side: undefined }).moment;
  /** Until when the moment at `at` hides Stockfish's moves, from the game's position before it. */
  function hiddenAt(at: number) {
    const { hidden, answer } = gameMoment(at);
    if (!hidden) return undefined;
    return answer ? ('until found' as const) : ('until judged' as const);
  }

  // The moment shown: its tries, judged on the analyses after each.
  const { moment, tryLines, tryErrors } = momentOf(screen);
  /** The moment `view` shows, with its tries' lines and why each one's search gave up. */
  function momentOf(view: Pick<ReviewScreen, 'ply' | 'tries' | 'shown' | 'board' | 'side'>) {
    const at = view.ply;
    const before = at > 0 ? lines[at - 1] : [];
    const tried = (view.tries.get(at) ?? []).map((uci) => [...before, uci]);
    const triedErrors = tried.map((line) => analysisError(ctrl, REVIEW_ENGINE, line, state));
    // The guide's moves there matter only to judge tries, or as the answer where the learner left it.
    const guide =
      lesson && at > 0 && (tried.length || at - 1 === leftAt) ? guideAt(lesson, before) : undefined;
    return {
      moment: momentAt({
        plies,
        moves: judged,
        analyses: final,
        legal,
        learner,
        leftAt,
        book: guide?.book ?? NO_BOOK,
        guide: at - 1 === leftAt ? guide?.answer : undefined,
        screen: view,
        tryAnalyses: storedAnalyses(ctrl, REVIEW_ENGINE, tried, state).map(finalOnly),
        tryFailed: triedErrors.map(Boolean),
      }),
      tryLines: tried,
      tryErrors: triedErrors,
    };
  }

  // The side line, judged as the game is, while the board shows it or the game's position it
  // left, where the learner can go back onto it.
  const offered =
    sideGame && sideFrom !== undefined
      ? { from: sideFrom, ...sideGame, ...judgeLine(store, lesson, sideGame) }
      : undefined;
  // While the board shows it: the side line, with its move shown and that move's ply from the start.
  const onSide =
    offered && screen.side
      ? { ...offered, at: screen.side.at, shown: offered.from + screen.side.at }
      : undefined;

  // The line the board shows and the positions along it: the side line's, at a moment the one
  // before its move and what's played there (its retry's), or the game's to `ply`.
  const retried = moment.shownMove && [...lines[ply - 1], moment.shownMove];
  const [shownLine, shownPlies] = onSide
    ? [onSide.lines[onSide.shown], onSide.plies]
    : retried
      ? [retried, replay(retried)]
      : [lines[moment.board === 'retry' ? ply - 1 : ply], plies];
  // The board's position in them. A shown move that isn't legal there stops the replay short
  // of it, and the board shows the last position reached.
  const shownAt = Math.min(shownLine.length, shownPlies.length - 1);

  useSearch(REVIEW_ENGINE, searchedLine() ?? null);
  /**
   * The position Stockfish searches: a try waiting for its search, then the
   * side line's move shown and the rest of its moves still waiting, as the
   * learner waits for them; else the review's own next (`nextSearch`).
   */
  function searchedLine() {
    if (moment.searching !== undefined) return tryLines[moment.searching];
    const forSide =
      offered &&
      sideSearch(
        {
          moves: offered.judged,
          book: offered.book,
          analyses: offered.analyses,
          failed: offered.failed,
        },
        offered.from,
        onSide?.shown,
      );
    if (offered && forSide !== undefined) return offered.lines[forSide];
    const next = nextSearch({ moves: judged, book, analyses, learner, dwelt, failed });
    return next === undefined ? undefined : lines[next];
  }

  const goto = (target: number) => dispatch({ type: 'goto', ply: target });
  /** Shows the `at`th move of the side line offered. */
  const toSide = (at: number) => offered && dispatch({ type: 'side', from: offered.from, at });
  const accuracy = (color: Color) => gameAccuracy(judged, final, book, color, failed);
  return {
    plies,
    ended,
    /** The position the board shows (`shownLine`), with what the board needs (`analyze`). */
    current: analyze(shownPlies[shownAt]),
    /** What each side is up and has taken by the position the board shows (`captures`). */
    captures: captures(shownPlies, shownAt),
    /** The moves to the position the board shows: the game's to `ply`, at a moment its retry's, or the side line's. */
    shownLine,
    /** The position the move card's moves are played from, which a row pointed at previews a move on. */
    pointedFrom: onSide ? onSide.plies[onSide.shown - 1].fen : plies[ply - 1]?.fen,
    /** What the move stepper and the arrow keys step through: the game, or the side line while on it. */
    steps: onSide
      ? {
          moves: onSide.line,
          ply: onSide.shown,
          goto: (target: number) =>
            target > onSide.from ? toSide(target - onSide.from) : goto(target),
        }
      : { moves, ply, goto },
    /**
     * The learner's side line, while the board shows it or the game's
     * position it left (`from`): each of its moves judged, and while on it,
     * the move shown (`at`, from 1).
     */
    side: offered && {
      from: offered.from,
      /** Its moves, from its first, each with its name and how it's judged so far. */
      moves: offered.judged
        .slice(offered.from)
        .map((move) => ({ ...move, san: offered.plies[move.ply + 1].move!.san })),
      at: onSide?.at,
      /** The move the board shows, while on it. */
      shown: onSide && {
        move: onSide.judged[onSide.shown - 1],
        san: onSide.plies[onSide.shown].move!.san,
        // A book move is the guide's: no other moves, as in the game.
        comparison: compareMove(
          onSide.plies,
          onSide.judged[onSide.shown - 1].status === 'book' ? [] : onSide.analyses,
          onSide.shown,
          learner,
        ),
        /**
         * Until when Stockfish's other moves stay hidden: at the side line's
         * first move, in place of the learner's move at a moment still hidden
         * (`Moment.hidden`), until a retry of the game's move finds a good one
         * or Show best there, or until the game's move is judged.
         */
        hidden: onSide.at === 1 ? hiddenAt(onSide.from + 1) : undefined,
        /** Why a search its label needs gave up, when one did. */
        failure: onSide.failure(onSide.shown),
        /** Searches again the positions its label needs whose search gave up. */
        tryAgain: () => onSide.tryAgain(onSide.shown),
      },
    },
    ply,
    pointed: screen.pointed,
    visited: screen.visited,
    dwelt,
    /** Each move as judged so far: `moves[n]` leads to `plies[n + 1]`. */
    moves: judged,
    /** How far Stockfish's analysis of each position has got: `analyses[n]` is of `plies[n]`. */
    analyses,
    /** Whether the guide recommends each move. */
    book,
    /** The board's ply after each of the learner's moments, in game order. */
    moments: shownMoments,
    /** The ply Next moment shows: after the earliest moment not visited yet. */
    nextMoment: nextMoment(shownMoments, screen.visited),
    /**
     * Why a search the label of the move leading to `plies[target]` needs
     * gave up, when one did: that move shows Try again (`tryAgain`).
     */
    failure: played.failure,
    tally: { white: tally(judged, 'white'), black: tally(judged, 'black') },
    /** The moment shown: what retrying it shows (`momentAt`). */
    moment,
    /** Each side's accuracy (`gameAccuracy`). */
    accuracy: { white: accuracy('white'), black: accuracy('black') },
    goto,
    point: (uci?: Uci) => dispatch({ type: 'point', uci }),
    /** Retry: the board goes back one move for a try. */
    retry: () => dispatch({ type: 'retry' }),
    /** Tries `uci` at the moment shown. */
    play: (uci: Uci) => dispatch({ type: 'try', uci }),
    /** Show best: shows the moment's answer. */
    showAnswer: () => dispatch({ type: 'show answer' }),
    /**
     * Plays `uci` on the board, but for a retry's try (`play`): the game's own move steps on, any
     * other plays on in a side line (`explore`, screen.ts) or, before a moment still hidden, tries it.
     */
    explore(uci: Uci) {
      const next = !screen.board && !screen.side && gameMoment(ply + 1);
      const hiddenNext = !!next && next.canRetry && next.hidden;
      dispatch({ type: 'explore', uci, shown: moment.shownMove, hiddenNext });
    },
    /** Shows the side line's `at`th move, from 1. */
    toSide,
    /** Why the search after the latest try at the moment shown gave up, when it did. */
    tryFailure: tryErrors.at(-1),
    /** Searches again the positions after the moment's tries whose search gave up. */
    searchTriesAgain() {
      tryLines.forEach((line, n) => {
        if (tryErrors[n]) void ctrl.invalidate(getAnalysis, REVIEW_ENGINE, line);
      });
    },
    /**
     * Searches again the positions the label of the move leading to
     * `plies[target]` needs whose search gave up; the move waits again
     * meanwhile, and so does each accuracy.
     */
    tryAgain: played.tryAgain,
  };
}

/** Where the review reads analyses from: the controller, and the store as its screen holds it (`useHeldState`). */
interface Store {
  readonly ctrl: Controller;
  readonly state: State<unknown>;
}

/** A line of moves from the start, with the positions along it, what each move gives up (`movesGivenUp`) and how many moves each allows. */
interface Line {
  readonly line: readonly Uci[];
  readonly plies: readonly Ply[];
  readonly givenUp: readonly number[];
  /** How many moves are legal in each position (`legalMoveCountAt`). */
  readonly legal: readonly number[];
}

/**
 * `line`'s moves judged from what the store holds, as `reviewMoves` judges
 * them: the game's, or the side line's, whose positions up to where it left
 * the game are the game's own in the store.
 */
function judgeLine(
  { ctrl, state }: Store,
  lesson: Lesson | undefined,
  { line, plies, givenUp, legal }: Line,
) {
  // The moves before each position: `lines[n]` leads to `plies[n]`.
  const lines = plies.map((_, n) => line.slice(0, n));
  const book = lesson ? bookMoves(lesson, line) : [];
  const analyses = storedAnalyses(ctrl, REVIEW_ENGINE, lines, state);
  const final = analyses.map(finalOnly);
  // Why each position's search gave up, where one did.
  const errors = lines.map((at) => analysisError(ctrl, REVIEW_ENGINE, at, state));
  const failed = new Set(errors.flatMap((error, n) => (error ? [n] : [])));
  const judged = reviewMoves({ plies, book, legal, analyses: final, failed, givenUp });
  // The positions the label of the move leading to `plies[target]` needs whose search gave up.
  const lostFor = (target: number) =>
    labelPositions(target - 1).filter((n) => lostPosition(failed, analyses, n));
  return {
    lines,
    book,
    analyses,
    final,
    failed,
    judged,
    /** Why a search the label of the move leading to `plies[target]` needs gave up, when one did. */
    failure(target: number) {
      const [lost] = lostFor(target);
      return lost === undefined ? undefined : errors[lost];
    },
    /** Searches again the positions that label needs whose search gave up. */
    tryAgain(target: number) {
      for (const n of lostFor(target)) void ctrl.invalidate(getAnalysis, REVIEW_ENGINE, lines[n]);
    },
  };
}

/**
 * The side line from the start: its moves, the positions along them, what
 * each move gives up and how many moves each allows. Kept by hand like the game's, since it changes
 * only as the learner plays on it, not as analyses land or the board steps.
 */
function useSideGame(
  moves: readonly Uci[],
  from: number | undefined,
  played: readonly Uci[] | undefined,
): Line | undefined {
  return useMemo(() => {
    if (from === undefined || !played) return undefined;
    const line = [...moves.slice(0, from), ...played];
    const plies = replay(line);
    return { line, plies, givenUp: movesGivenUp(plies), legal: legalCounts(plies) };
  }, [moves, from, played]);
}

/** How many moves are legal in each of `plies`' positions (`legalMoveCountAt`). */
const legalCounts = (plies: readonly Ply[]) => plies.map(({ fen }) => legalMoveCountAt(fen));

/** A review on a page: what `useReview` returns. */
export type Review = ReturnType<typeof useReview>;
