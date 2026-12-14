import { useController } from '@data-client/react';
import { useNeedsStockfish } from '@/engine/demand';
import type { PgnResult } from '@/game/origin';
import { useEffect, useMemo, useReducer } from 'react';

import type { BookLabel } from '@/analysis/quality';
import { useHeldState } from '@/context/inFront';
import { finalOnly } from '@/evaluation/evaluation';
import { clampPly } from '@/game/game';
import { captures } from '@/game/material';
import { analyze, type Color, legalMoveCountAt, replay } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { bookMoves } from '@/lesson/select';
import { analysisError, getAnalysis, storedAnalyses, useSearch } from '@/resources/analysis';

import { gameAccuracy } from './accuracy';
import { nextSearch } from './order';
import { movesGivenUp } from './refine';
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
import { sideMoves, sideSearch } from './side';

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
  useEffect(() => {
    const timer = setTimeout(() => dispatch({ type: 'dwell', ply }), DWELL_MS);
    return () => clearTimeout(timer);
  }, [ply]);

  // Kept by hand: the compiler doesn't keep `plies` past `useSearch`, and what each move
  // gives up (a search of every capture) should be worked out once a game, not each render.
  const plies = useMemo(() => replay(moves), [moves]);
  const givenUp = useMemo(() => movesGivenUp(plies), [plies]);
  // The moves before each position: `lines[n]` leads to `plies[n]`.
  const lines = plies.map((_, n) => moves.slice(0, n));
  const book = lesson ? bookMoves(lesson, moves) : [];
  const legal = plies.map(({ fen }) => legalMoveCountAt(fen));
  const analyses = storedAnalyses(ctrl, REVIEW_ENGINE, lines, state);
  const final = analyses.map(finalOnly);
  // Why each position's search gave up, where one did.
  const errors = lines.map((line) => analysisError(ctrl, REVIEW_ENGINE, line, state));
  const failed = new Set(errors.flatMap((error, n) => (error ? [n] : [])));
  const judged = reviewMoves({ plies, book, legal, analyses: final, failed, givenUp });
  const leftAt = lesson && leftGuide(lesson, moves, learner, book);
  // The board's ply after each moment's move.
  const shownMoments = moments(judged, learner, leftAt).map((move) => move + 1);

  // The moment shown: its tries, judged on the analyses after each.
  const { moment, tryLines, tryErrors } = momentOf(screen);
  function momentOf(shown: Pick<ReviewScreen, 'ply' | 'tries' | 'shown' | 'board'>) {
    const at = shown.ply;
    const before = at > 0 ? lines[at - 1] : [];
    const tried = (shown.tries.get(at) ?? []).map((uci) => [...before, uci]);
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
        screen: shown,
        tryAnalyses: storedAnalyses(ctrl, REVIEW_ENGINE, tried, state).map(finalOnly),
        tryFailed: triedErrors.map(Boolean),
      }),
      tryLines: tried,
      tryErrors: triedErrors,
    };
  }
  // The side line, while the board shows it or the game's position it left, where it can go back onto it.
  const { side } = screen;
  const sideOf =
    side && (screen.board === 'side' || (ply === side.from && !screen.board))
      ? sideAt(side.from, side.moves)
      : undefined;
  // The side line's ply the board shows, counted from the start, while on it.
  const sideShown = screen.board === 'side' && side && sideOf ? side.from + side.at : undefined;
  function sideAt(from: number, played: readonly Uci[]) {
    const line = [...moves.slice(0, from), ...played];
    const ahead = played.map((_, n) => line.slice(0, from + n + 1));
    const sideErrors = ahead.map((at) => analysisError(ctrl, REVIEW_ENGINE, at, state));
    return {
      line,
      lines: [...lines.slice(0, from + 1), ...ahead],
      plies: replay(line),
      analyses: [
        ...analyses.slice(0, from + 1),
        ...storedAnalyses(ctrl, REVIEW_ENGINE, ahead, state),
      ],
      failed: (n: number) => (n > from ? !!sideErrors[n - from - 1] : failed.has(n)),
    };
  }

  // The line the board shows: the game's to `ply`, at a moment the one before its move and what's
  // played there, or the side line's to the move shown.
  const shownLine =
    sideShown !== undefined && sideOf
      ? sideOf.lines[sideShown]
      : moment.shownMove
        ? [...lines[ply - 1], moment.shownMove]
        : lines[moment.board === 'retry' ? ply - 1 : ply];
  // The positions along it: the game's, at a moment its retry's, or the side line's.
  const shownPlies =
    sideShown !== undefined && sideOf ? sideOf.plies : moment.shownMove ? replay(shownLine) : plies;
  // The board's position in them. A shown move that isn't legal there stops the replay short
  // of it, and the board shows the last position reached.
  const shownAt = Math.min(shownLine.length, shownPlies.length - 1);

  // A try waiting for its search goes first, then the side line's move shown: the learner is waiting for them.
  const next = nextSearch({ moves: judged, book, analyses, learner, dwelt, failed });
  const sideNext =
    sideShown !== undefined && sideOf
      ? sideSearch(sideOf.analyses, sideOf.failed, sideShown)
      : undefined;
  const searched =
    moment.searching !== undefined
      ? tryLines[moment.searching]
      : sideNext !== undefined && sideOf
        ? sideOf.lines[sideNext]
        : next === undefined
          ? undefined
          : lines[next];
  useSearch(REVIEW_ENGINE, searched ?? null);
  // The steps the move stepper and the arrow keys take: along the side line while on it, else the game's.
  const steps =
    sideShown !== undefined && side && sideOf
      ? {
          moves: sideOf.line,
          ply: sideShown,
          goto: (target: number) =>
            target > side.from
              ? dispatch({ type: 'side', at: target - side.from })
              : dispatch({ type: 'goto', ply: target }),
        }
      : { moves, ply, goto: (target: number) => dispatch({ type: 'goto', ply: target }) };
  // The positions the label of the move leading to `plies[target]` needs whose search gave up.
  const lostFor = (target: number) =>
    labelPositions(target - 1).filter((n) => lostPosition(failed, analyses, n));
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
    pointedFrom:
      sideShown !== undefined
        ? shownPlies[sideShown - 1].fen
        : ply > 0
          ? plies[ply - 1].fen
          : undefined,
    /** What the move stepper and the arrow keys step through: the game, or the side line while on it. */
    steps,
    /**
     * The learner's side line, while the board shows it (`at`, its move
     * shown, from 1) or the game's position it left (`from`).
     */
    side:
      side && sideOf
        ? {
            from: side.from,
            at: sideShown === undefined ? undefined : side.at,
            /**
             * Whether the side line's first move keeps Stockfish's other moves
             * hidden: where it stands in for the learner's move at a moment
             * still hidden (`Moment.hidden`), as a try there would.
             */
            hidden: momentOf({ ...screen, ply: side.from + 1, board: undefined }).moment.hidden,
            moves: sideMoves({
              ...sideOf,
              from: side.from,
              learner,
              book: (before) => (lesson ? guideAt(lesson, sideOf.lines[before]).book : NO_BOOK),
            }),
          }
        : undefined,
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
    failure(target: number) {
      const [lost] = lostFor(target);
      return lost === undefined ? undefined : errors[lost];
    },
    tally: { white: tally(judged, 'white'), black: tally(judged, 'black') },
    /** The moment shown: what retrying it shows (`momentAt`). */
    moment,
    /** Each side's accuracy (`gameAccuracy`). */
    accuracy: { white: accuracy('white'), black: accuracy('black') },
    goto: (target: number) => dispatch({ type: 'goto', ply: target }),
    point: (uci?: Uci) => dispatch({ type: 'point', uci }),
    /** Retry: the board goes back one move for a try. */
    retry: () => dispatch({ type: 'retry' }),
    /** Tries `uci` at the moment shown. */
    play: (uci: Uci) => dispatch({ type: 'try', uci }),
    /** Show best: shows the moment's answer. */
    showAnswer: () => dispatch({ type: 'show answer' }),
    /**
     * Plays `uci` on the board off a retry: the game's own move steps on,
     * any other plays on in the side line (`explore`, screen.ts).
     */
    explore: (uci: Uci) => dispatch({ type: 'explore', uci, shown: moment.shownMove }),
    /** Shows the side line's `at`th move; 0 goes back to the game's position it left. */
    toSide: (at: number) => dispatch({ type: 'side', at }),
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
    tryAgain(target: number) {
      for (const n of lostFor(target)) void ctrl.invalidate(getAnalysis, REVIEW_ENGINE, lines[n]);
    },
  };
}

/** A review on a page: what `useReview` returns. */
export type Review = ReturnType<typeof useReview>;
