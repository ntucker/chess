import { useController, useSuspense } from '@data-client/react';
import { useNeedsStockfish } from '@/engine/demand';
import type { PgnResult } from '@/game/origin';
import { use, useEffect, useMemo, useReducer } from 'react';

import type { BookLabel } from '@/analysis/quality';
import { useHeldState } from '@/context/inFront';
import { type FinalAnalysis, finalOnly } from '@/evaluation/evaluation';
import { clampPly } from '@/game/game';
import { captures } from '@/game/material';
import { analyze, type Color, legalMoveCountAt, type Ply, replay } from '@/game/replay';
import { guideList } from '@/lesson/guideList';
import type { Lesson, Uci } from '@/lesson/lesson';
import { bookMoves, type Candidate, lineKeys } from '@/lesson/select';
import { useRowVerdicts } from '@/lesson/useRowVerdicts';
import { lessonView } from '@/lesson/view';
import { playedLesson } from '@/opportunity/saved';
import type { SavedProgress } from '@/progress/progress';
import {
  analysisError,
  getAnalysis,
  searchState,
  storedAnalyses,
  useSearch,
} from '@/resources/analysis';
import { LessonIndexContext } from '@/resources/lesson';
import { getProgress } from '@/resources/progress';
import { useSavedSetups } from '@/resources/savedSetups';
import { useSettings } from '@/settings/SettingsProvider';

import { gameAccuracy } from './accuracy';
import { nextSearch } from './order';
import { movesGivenUp } from './refine';
import { guideAt, momentAt } from './retry';
import { labelPositions, lostPosition, moments, nextMoment, reviewMoves, tally } from './review';
import { DWELL_MS, reviewedGame, reviewReducer, startReview } from './screen';
import { gameTheory, learnerLeft, type Theory } from './theory';

/** The review judges with Stockfish lite whatever the settings say, as lessons do. */
export const REVIEW_ENGINE = 'stockfish';

/** No guide moves to judge tries by, the same each render, like `NO_VERDICTS` in src/lesson/guidance.ts. */
const NO_BOOK: ReadonlyMap<Uci, BookLabel> = new Map();

/** No rows to judge, the same each render. */
const NO_ROWS: readonly Candidate[] = [];

/** No rows to search, the same each render. */
const NO_LINES: readonly (readonly Uci[])[] = [];

/** What the review is of. */
interface ReviewOf {
  /** The game's moves, from the starting position. */
  readonly moves: readonly Uci[];
  /** The learner's side: their moves are the moments, and the board shows it at the bottom. */
  readonly learner: Color;
  /**
   * The lesson whose guide the game is compared with (`theory`). Its moves as
   * the lesson screen plays it (`playedLesson`: with the learner's saved
   * set-ups and the first moves of the other openings it was picked among)
   * are book, never searched.
   */
  readonly lesson?: Lesson;
  /**
   * `lesson` was guessed from the game's moves, not named by the address.
   * Where the learner left a guessed guide is a moment to retry only once
   * they've studied its lesson (have progress in it).
   */
  readonly guessed?: boolean;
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
export function useReview({ moves, learner, lesson, guessed, opensAt, ended }: ReviewOf) {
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
  const saved = useSavedSetups(lesson?.id);
  // The lesson as the game played it, as its screen plays it (`playedLesson`).
  const asPlayed = useMemo(
    () => lesson && playedLesson(lesson, saved, index),
    [lesson, saved, index],
  );
  const book = useMemo(() => (asPlayed ? bookMoves(asPlayed, moves) : []), [asPlayed, moves]);
  const theory = useMemo(
    () => (lesson ? gameTheory(lesson, moves, keys) : undefined),
    [lesson, moves, keys],
  );
  // The moves before each position: `lines[n]` leads to `plies[n]`.
  const lines = plies.map((_, n) => moves.slice(0, n));
  const legal = plies.map(({ fen }) => legalMoveCountAt(fen));
  const analyses = storedAnalyses(ctrl, REVIEW_ENGINE, lines, state);
  const final = analyses.map(finalOnly);
  // Why each position's search gave up, where one did.
  const errors = lines.map((line) => analysisError(ctrl, REVIEW_ENGINE, line, state));
  const failed = new Set(errors.flatMap((error, n) => (error ? [n] : [])));
  const judged = reviewMoves({ plies, book, legal, analyses: final, failed, givenUp });
  // Read from the device, as the lesson's list reads it.
  const progress = useSuspense(getProgress);
  const studied = lesson && (!guessed || !!progress[lesson.id]);
  const leftAt = theory && studied ? learnerLeft(theory, learner, book) : undefined;
  const { shown: shownTheory, unjudged } = useShownTheory({
    lesson: asPlayed,
    theory,
    moves,
    plies,
    ply,
    learner,
    before: final[ply - 1],
    progress,
  });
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
  // Once every move is judged, where the guide's rows lead, as the lesson judges them:
  // each not yet final whose search didn't give up.
  const rowSearch = unjudged.find((line) => {
    const searched = searchState(ctrl, REVIEW_ENGINE, line, state);
    return searched === 'none' || searched === 'started';
  });
  const searched =
    moment.searching !== undefined
      ? tryLines[moment.searching]
      : next === undefined
        ? rowSearch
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

/**
 * The game against the guide at the move the review shows, `plies[ply]`
 * (from 1): where the game stopped following the guide, the move's
 * `GuideStep` (none at the start), and the guide's list where it was played
 * (`guideList`), as the lesson lists it there: its rows judged by Stockfish
 * (`useRowVerdicts`, from `before`, that position's final analysis) and
 * marked by the learner's `progress`; none without a `theory`. `lesson` is
 * as the lesson screen plays it (`playedLesson`). With it, `unjudged`: the
 * lines to where the list's rows without a verdict lead; searched, each
 * gives its row a verdict.
 */
function useShownTheory({
  lesson,
  theory,
  moves,
  plies,
  ply,
  learner,
  before,
  progress,
}: {
  readonly lesson?: Lesson;
  readonly theory?: Theory;
  readonly moves: readonly Uci[];
  readonly plies: readonly Ply[];
  readonly ply: number;
  readonly learner: Color;
  readonly before?: FinalAnalysis;
  readonly progress: SavedProgress;
}) {
  const index = use(LessonIndexContext);
  const settings = useSettings();
  const { opponent } = settings;
  // The position the move was played in, `plies[at]`, and the moves to it.
  const at = Math.max(ply - 1, 0);
  const line = useMemo(() => moves.slice(0, at), [moves, at]);
  const view = useMemo(
    () =>
      lesson && theory && ply > 0
        ? lessonView({ lesson, line, ply: line.length, opponent })
        : undefined,
    [lesson, theory, ply, line, opponent],
  );
  const verdicts = useRowVerdicts(
    line,
    view?.candidates ?? NO_ROWS,
    before,
    plies[at].turn,
    learner,
  );
  const list = useMemo(
    () =>
      lesson && view
        ? guideList({
            lesson,
            index,
            view,
            line,
            learner,
            opponent,
            switches: settings,
            progress,
            verdicts,
            played: moves[at],
          })
        : undefined,
    [lesson, view, index, line, learner, opponent, settings, progress, verdicts, moves, at],
  );
  // The rows Stockfish doesn't list there, judged where they lead once that is searched.
  const unjudged = useMemo(
    () =>
      before && list
        ? list.candidates
            .filter(({ move }) => !verdicts.has(move.uci))
            .map(({ move }) => [...line, move.uci])
        : NO_LINES,
    [before, list, verdicts, line],
  );
  const shown = useMemo(
    () =>
      theory && {
        departure: theory.departure,
        step: ply > 0 ? theory.steps[ply - 1] : undefined,
        list,
      },
    [theory, ply, list],
  );
  return { shown, unjudged };
}
