import { useController } from '@data-client/react';
import { useNeedsStockfish } from '@/engine/demand';
import type { PgnResult } from '@/game/origin';
import { use, useEffect, useMemo, useReducer } from 'react';

import type { BookLabel } from '@/analysis/quality';
import { useHeldState } from '@/context/inFront';
import { finalOnly } from '@/evaluation/evaluation';
import { clampPly } from '@/game/game';
import { captures } from '@/game/material';
import { analyze, type Color, legalMoveCountAt, replay } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { withOpenings } from '@/lesson/openings';
import { guideList } from '@/lesson/guideList';
import { bookMoves, lineKeys } from '@/lesson/select';
import { analysisError, getAnalysis, storedAnalyses, useSearch } from '@/resources/analysis';
import { LessonIndexContext } from '@/resources/lesson';
import type { SavedProgress } from '@/progress/progress';
import { useSettings } from '@/settings/SettingsProvider';

import { gameAccuracy } from './accuracy';
import { nextSearch } from './order';
import { movesGivenUp } from './refine';
import { guideAt, momentAt } from './retry';
import { labelPositions, lostPosition, moments, nextMoment, reviewMoves, tally } from './review';
import { DWELL_MS, reviewedGame, reviewReducer, startReview } from './screen';
import { moveVerdicts } from './comparison';
import { gameTheory, learnerLeft } from './theory';

/** The review judges with Stockfish lite whatever the settings say, as lessons do. */
export const REVIEW_ENGINE = 'stockfish';

/** No guide moves to judge tries by, the same each render, like `NO_VERDICTS` in src/lesson/guidance.ts. */
const NO_BOOK: ReadonlyMap<Uci, BookLabel> = new Map();

/** No progress yet, for a review that isn't given any. */
const NO_PROGRESS: SavedProgress = {};

/** What the review is of. */
interface ReviewOf {
  /** The game's moves, from the starting position. */
  readonly moves: readonly Uci[];
  /** The learner's side: their moves are the moments, and the board shows it at the bottom. */
  readonly learner: Color;
  /**
   * The lesson whose guide the game is compared with (`theory`). Its guide's
   * moves, and the first moves of the other openings it was picked among
   * (`withOpenings`), are book, never searched.
   */
  readonly lesson?: Lesson;
  /** The learner's progress in every lesson: the guide's list marks its rows by it. */
  readonly progress?: SavedProgress;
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
export function useReview({ moves, learner, lesson, progress, opensAt, ended }: ReviewOf) {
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
  const keys = useMemo(() => lineKeys(moves), [moves]);
  const index = use(LessonIndexContext);
  // The lesson as the game played it: with the first moves of the openings it was picked among.
  const asPlayed = useMemo(() => lesson && withOpenings(lesson, index), [lesson, index]);
  const book = useMemo(() => (asPlayed ? bookMoves(asPlayed, moves) : []), [asPlayed, moves]);
  const theory = useMemo(
    () => (lesson ? gameTheory(lesson, moves, keys) : undefined),
    [lesson, moves, keys],
  );
  const settings = useSettings();
  // The moves before each position: `lines[n]` leads to `plies[n]`.
  const lines = plies.map((_, n) => moves.slice(0, n));
  const legal = plies.map(({ fen }) => legalMoveCountAt(fen));
  const analyses = storedAnalyses(ctrl, REVIEW_ENGINE, lines, state);
  const final = analyses.map(finalOnly);
  // Why each position's search gave up, where one did.
  const errors = lines.map((line) => analysisError(ctrl, REVIEW_ENGINE, line, state));
  const failed = new Set(errors.flatMap((error, n) => (error ? [n] : [])));
  const judged = reviewMoves({ plies, book, legal, analyses: final, failed, givenUp });
  const leftAt = theory && learnerLeft(theory, learner, book);
  // At the move shown: where it stands against the guide, and the guide's list where it was
  // played, as the lesson lists it there.
  const shownTheory = asPlayed &&
    theory && {
      departure: theory.departure,
      step: ply > 0 ? theory.steps[ply - 1] : undefined,
      list:
        ply > 0
          ? guideList({
              lesson: asPlayed,
              index,
              line: lines[ply - 1],
              opponent: settings.opponent,
              switches: settings,
              progress: progress ?? NO_PROGRESS,
              verdicts: moveVerdicts(plies, final, ply, learner),
            })
          : undefined,
    };
  // The board's ply after each moment's move.
  const shownMoments = moments(judged, learner, leftAt).map((move) => move + 1);

  // The moment shown: its tries, judged on the analyses after each.
  const base = ply > 0 ? lines[ply - 1] : [];
  const tryLines = (screen.tries.get(ply) ?? []).map((uci) => [...base, uci]);
  const tryErrors = tryLines.map((line) => analysisError(ctrl, REVIEW_ENGINE, line, state));
  // The guide's moves there matter only to judge tries, or as the answer where the learner left it.
  const guide =
    asPlayed && ply > 0 && (tryLines.length || ply - 1 === leftAt)
      ? guideAt(asPlayed, base)
      : undefined;
  const moment = momentAt({
    plies,
    moves: judged,
    analyses: final,
    legal,
    learner,
    leftAt,
    book: guide?.book ?? NO_BOOK,
    guide: ply - 1 === leftAt ? guide?.answer : undefined,
    screen,
    tryAnalyses: storedAnalyses(ctrl, REVIEW_ENGINE, tryLines, state).map(finalOnly),
    tryFailed: tryErrors.map(Boolean),
  });
  // The line the board shows: the game's to `ply`, or at a moment, the one before its move and what's played there.
  const shownLine = moment.shownMove
    ? [...base, moment.shownMove]
    : lines[moment.board === 'retry' ? ply - 1 : ply];
  // The positions along it: the game's, or at a moment its retry's.
  const shownPlies = moment.shownMove ? replay(shownLine) : plies;
  // The board's position in them. A shown move that isn't legal there stops the replay short
  // of it, and the board shows the last position reached.
  const shownAt = Math.min(shownLine.length, shownPlies.length - 1);

  // A try waiting for its search goes first: the learner is waiting for it.
  const next = nextSearch({ moves: judged, book, analyses, learner, dwelt, failed });
  const searched =
    moment.searching !== undefined
      ? tryLines[moment.searching]
      : next === undefined
        ? undefined
        : lines[next];
  useSearch(REVIEW_ENGINE, searched ?? null);
  // The positions the label of the move leading to `plies[target]` needs whose search gave up.
  const lostFor = (target: number) =>
    labelPositions(target - 1).filter((n) => lostPosition(failed, analyses, n));
  const accuracy = (side: Color) => gameAccuracy(judged, final, book, side, failed);
  return {
    plies,
    ended,
    /** The position the board shows (`shownLine`), with what the board needs (`analyze`). */
    current: analyze(shownPlies[shownAt]),
    /** What each side is up and has taken by the position the board shows (`captures`). */
    captures: captures(shownPlies, shownAt),
    /** The moves to the position the board shows: the game's to `ply`, or at a moment its retry's. */
    shownLine,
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
    /**
     * The game against the lesson's guide: where it stopped following it
     * (`gameTheory`), the move shown's `GuideStep` (none at the start), and
     * the guide's list where that move was played (`guideList`). None
     * without a guide to compare with.
     */
    theory: shownTheory,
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
