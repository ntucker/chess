import { useController, useSuspense } from '@data-client/react';
import { useNeedsStockfish } from '@/engine/demand';
import type { PgnResult } from '@/game/origin';
import { use, useEffect, useMemo, useReducer } from 'react';

import { useHeldState } from '@/context/inFront';
import type { FinalAnalysis } from '@/evaluation/evaluation';
import { clampPly } from '@/game/game';
import { type Color, dropMove, placeDrop, type Ply } from '@/game/replay';
import { guideList } from '@/lesson/guideList';
import { shownRows, verdictSearch } from '@/lesson/guidance';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { isPicking } from '@/lesson/openings';
import { bookMoves, type Candidate, opponentBand } from '@/lesson/select';
import { useListSteps, useStepSources } from '@/lesson/useListSteps';
import { useRowVerdicts } from '@/lesson/useRowVerdicts';
import { lessonView } from '@/lesson/view';
import { useListShares } from '@/lichess/useListShares';
import { playedLesson, type SavedSetup } from '@/opportunity/saved';
import { touched, type SavedProgress } from '@/progress/progress';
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

import { type JudgedLine, judgeLine, type Line, lineOf, type Searches } from './line';
import { nextSearch, sideSearch } from './order';
import {
  DWELL_MS,
  gameBack,
  offeredLine,
  reviewedGame,
  reviewReducer,
  sideAt,
  startReview,
} from './screen';
import { shownReview } from './shown';
import { gameTheory } from './theory';

/** The review judges with Stockfish lite whatever the settings say, as lessons do. */
export const REVIEW_ENGINE = 'stockfish';

/** No rows to judge, the same each render. */
const NO_ROWS: readonly Candidate[] = [];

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
   * they've studied its lesson (have a mark in it, `touched`).
   */
  readonly guessed?: boolean;
  /** The move the review opens at, as a shared link names it; the start without one. */
  readonly opensAt?: number;
  /**
   * The game was played in Practice: each mistake hides Stockfish's moves
   * until a retry finds a better move or Show best. Any other game shows them at once.
   */
  readonly practice: boolean;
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
 * const review = useReview({ moves, learner: 'black', lesson, practice: true });
 * ```
 */
export function useReview({ moves, learner, lesson, guessed, opensAt, practice, ended }: ReviewOf) {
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
  const { ply } = screen;
  // Onto or off a side line, the board rests on its ply afresh: stepping onto one clears the rest.
  const onLine = sideAt(screen) !== undefined;
  useEffect(() => {
    const timer = setTimeout(() => dispatch({ type: 'dwell', ply }), DWELL_MS);
    return () => clearTimeout(timer);
  }, [ply, onLine]);

  // Kept by hand: the compiler doesn't keep it past `useSearch`, and it should be worked out once
  // a game, not each render.
  const gameLine = useMemo(() => lineOf(moves), [moves]);
  const sideLine = useSideLine(moves, ply, offeredLine(screen));
  const index = use(LessonIndexContext);
  const saved = useSavedSetups(lesson?.id);
  // The lesson as the game played it, as its screen plays it (`playedLesson`).
  const asPlayed = useMemo(
    () => lesson && playedLesson(lesson, saved, index),
    [lesson, saved, index],
  );
  // Compared with the lesson as played, as the book labels and the guide's list are.
  const theory = useMemo(
    () => (asPlayed ? gameTheory(asPlayed, moves, gameLine.keys) : undefined),
    [asPlayed, moves, gameLine],
  );
  // Read from the device, as the lesson's list reads it.
  const progress = useSuspense(getProgress);

  const searches: Searches = {
    analysis: (line) => storedAnalyses(ctrl, REVIEW_ENGINE, [line], state)[0],
    error: (line) => analysisError(ctrl, REVIEW_ENGINE, line, state),
  };
  const judge = (line: Line) =>
    judgeLine(line, asPlayed ? bookMoves(asPlayed, line.moves, line.keys) : [], searches);
  const played = judge(gameLine);
  const side = sideLine && judge(sideLine);
  const shown = shownReview({
    game: played,
    side,
    learner,
    practice,
    lesson: asPlayed,
    theory,
    studied: lesson && (!guessed || touched(progress[lesson.id])),
    screen,
    searches,
  });
  const { stepped, moment, tryLines } = shown;

  // The same set until the positions change, though each analysis that lands lists them again.
  const hiddenKeys = shown.hiddenKeys.join('\n');
  const withheld = useMemo(
    () => (hiddenKeys ? new Set(hiddenKeys.split('\n')) : undefined),
    [hiddenKeys],
  );
  // None while hidden, so nothing is asked for its rows.
  const shownList = useGuideList({
    moves: stepped.line.moves,
    plies: stepped.line.plies,
    ply: stepped.ply,
    before: stepped.line.final[stepped.ply - 1],
    lesson: shown.hidden ? undefined : asPlayed,
    shipped: lesson,
    saved,
    learner,
    withheld,
    progress,
    rareAt: screen.rareAt,
  });

  useSearch(REVIEW_ENGINE, searchedLine() ?? null);
  /**
   * The position Stockfish searches: a try waiting for its search, then the
   * side line's move shown and the rest of its moves still waiting, as the
   * learner waits for them; else the review's own next (`nextSearch`); once
   * every move is judged, what the guide's list needs for its verdicts
   * (`listSearch`).
   */
  function searchedLine() {
    if (moment.searching !== undefined) return tryLines[moment.searching];
    const forSide = side && sideSearch(searchedOf(side), ply, onLine ? stepped.ply : undefined);
    if (side && forSide !== undefined) return side.lines[forSide];
    const next = nextSearch({ ...searchedOf(played), learner, dwelt: screen.dwelt });
    if (next !== undefined) return played.lines[next];
    return listSearch();
  }

  /**
   * The search the guide's list at the move shown needs for its verdicts,
   * as the lesson judges its list (`verdictSearch`): first the position
   * itself, which a book move there doesn't need searched in full, then
   * where its rows lead.
   */
  function listSearch() {
    if (!shownList) return undefined;
    const { list, rareShown } = shownList;
    const at = stepped.ply - 1;
    const from = stepped.line.moves.slice(0, at);
    const searchOf = (line: readonly Uci[]) => searchState(ctrl, REVIEW_ENGINE, line, state);
    if (!stepped.line.final[at]) return searchOf(from) === 'failed' ? undefined : from;
    // Ready: the review's own searches are done (`nextSearch`), and the position's is final.
    const row = verdictSearch({ ...list, pointedMove: screen.pointed }, rareShown, true, (uci) =>
      searchOf([...from, uci]),
    );
    return row === undefined ? undefined : [...from, row];
  }

  const goto = (target: number) => dispatch({ type: 'goto', ply: target });
  /** Tries `uci` at the moment shown. */
  const play = (uci: Uci) => dispatch({ type: 'try', uci });
  /**
   * Plays `uci` on the board, but for a retry's try (`play`): the game's own move steps on, any
   * other plays on in a side line (`explore`, screen.ts) or, before a moment still hidden, tries it.
   */
  function explore(uci: Uci) {
    dispatch({
      type: 'explore',
      uci,
      shown: moment.shownMove,
      hiddenNext: !screen.board && shown.hiddenNextAt(ply),
    });
  }
  function instead(uci: Uci) {
    const back = gameBack(screen);
    dispatch({
      type: 'instead',
      uci,
      hiddenNext: back !== undefined && shown.hiddenNextAt(back),
    });
  }
  /** Shows the `at`th move of the side line offered. */
  const toSide = (at: number) => dispatch({ type: 'side', at });
  /** Searches the position after `line` again, whose search gave up. */
  const searchAgain = (line: readonly Uci[]) =>
    void ctrl.invalidate(getAnalysis, REVIEW_ENGINE, line);
  return {
    ...shown,
    ended,
    drag: {
      ...shown.drag,
      /**
       * Plays what a drop on the board plays: on a retry, the learner's try (`play`); else the
       * side to move plays on (`explore`), and the side that played the board's move plays
       * another in its place (`instead`), from the position before it.
       */
      drop(from: string, to: string) {
        const { current, boardMove } = shown;
        if (from in current.dests) {
          const uci = dropMove(current.fen, from, to);
          if (uci) (moment.board === 'retry' ? play : explore)(uci);
        } else if (boardMove) {
          const uci = placeDrop(boardMove.before, boardMove.move, from, to);
          if (uci) instead(uci);
        }
      },
    },
    /** What the move stepper and the arrow keys step through: the game, or the side line while on it. */
    steps: {
      moves: stepped.line.moves,
      ply: stepped.ply,
      goto: (target: number) => (onLine && target > ply ? toSide(target - ply) : goto(target)),
    },
    /** The guide's list where the move the board shows, the game's or the side line's, was played (`useGuideList`). */
    guideList: shownList,
    goto,
    point: (uci?: Uci) => dispatch({ type: 'point', uci }),
    /** Shows or hides the rare rows of the guide's list at the move shown (`guideList`). */
    showRare: (rare: boolean) =>
      dispatch({ type: 'rare', at: rare ? shownList?.list.position : undefined }),
    /** Retry: the board goes back one move for a try. */
    retry: () => dispatch({ type: 'retry' }),
    /** Show best: shows the moment's answer. */
    showAnswer: () => dispatch({ type: 'show answer' }),
    /**
     * Plays `uci` in place of the move the board shows (`instead`, screen.ts): from the position
     * before it, as `explore` plays there, or as a try on a retry.
     */
    instead,
    /** Shows the side line's `at`th move, from 1. */
    toSide,
    /** Searches again the positions after the moment's tries whose search gave up. */
    searchTriesAgain: () => tryLines.filter((line) => searches.error(line)).forEach(searchAgain),
    /**
     * Searches again the positions whose search `failure` says gave up at
     * `target`; the move waits again meanwhile, and so does each accuracy.
     */
    tryAgain: (target: number) => stepped.line.lostLines(target).forEach(searchAgain),
  };
}

/** What the search order reads of a line judged so far (`nextSearch`, `sideSearch`). */
const searchedOf = ({ judged, book, analyses, failed }: JudgedLine) => ({
  moves: judged,
  book,
  analyses,
  failed,
});

/**
 * The `offered` side line (`offeredLine`) from the start of the game. Kept by hand like the
 * game's, since it changes only as the learner plays on it, not as analyses land or the board
 * steps; a hook of its own, as the compiler can't keep a dependency read from the screen.
 */
const useSideLine = (moves: readonly Uci[], ply: number, offered: readonly Uci[] | undefined) =>
  useMemo(() => offered && lineOf([...moves.slice(0, ply), ...offered]), [moves, ply, offered]);

/** A review on a page: what `useReview` returns. */
export type Review = ReturnType<typeof useReview>;

/**
 * The guide's list in the position a move was played from, as the lesson
 * lists it there (`guideList`), for the `ply`th of `moves` (from 1), the
 * game's or a side line's: its rows judged by Stockfish (`useRowVerdicts`,
 * from `before`, that position's final analysis), said what they do for the
 * opportunities of the `shipped` lesson and the learner's `saved` set-ups
 * (`useListSteps`; the set-up finder runs only in the lesson, so its unsaved
 * finds are left out), and marked by the learner's `progress`, its rare rows
 * shown where it lists the position `rareAt`. None at the start, without a
 * `lesson` (as the lesson screen plays it: `playedLesson`), or where the
 * guide lists nothing. It says nothing yet of a move that leads to one of the
 * `withheld` positions (`useListSteps`).
 */
function useGuideList({
  lesson,
  shipped,
  saved,
  moves,
  plies,
  ply,
  learner,
  before,
  withheld,
  progress,
  rareAt,
}: {
  readonly lesson?: Lesson;
  readonly shipped?: Lesson;
  readonly saved: readonly SavedSetup[];
  readonly moves: readonly Uci[];
  readonly plies: readonly Ply[];
  readonly ply: number;
  readonly learner: Color;
  readonly before?: FinalAnalysis;
  readonly withheld?: ReadonlySet<PositionKey>;
  readonly progress: SavedProgress;
  readonly rareAt?: PositionKey;
}) {
  const index = use(LessonIndexContext);
  const settings = useSettings();
  const { opponent } = settings;
  // The position the move was played in, `plies[at]`, and the moves to it.
  const at = Math.max(ply - 1, 0);
  const line = useMemo(() => moves.slice(0, at), [moves, at]);
  const view = useMemo(
    () =>
      lesson && ply > 0 ? lessonView({ lesson, line, ply: line.length, opponent }) : undefined,
    [lesson, ply, line, opponent],
  );
  const picking = !!lesson && isPicking(index, lesson.side, line);
  const sources = useStepSources(shipped, shipped && opponentBand(shipped, opponent), saved);
  const { steps, stepRows } = useListSteps({
    view,
    line,
    mode: 'explore',
    picking,
    sources,
    withheld,
  });
  const verdicts = useRowVerdicts(
    line,
    view ? [...view.candidates, ...stepRows] : NO_ROWS,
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
            picking,
            switches: settings,
            progress,
            verdicts,
            played: moves[at],
            steps,
            stepRows,
          })
        : undefined,
    [
      lesson,
      view,
      index,
      line,
      learner,
      opponent,
      picking,
      settings,
      progress,
      verdicts,
      moves,
      at,
      steps,
      stepRows,
    ],
  );
  // The rows Stockfish doesn't list there, judged where they lead once that is searched.
  const rareShown = list !== undefined && list.position === rareAt;
  const live = useListShares({
    line,
    opponent,
    picking,
    stepsReady: sources !== undefined,
    rows: list ? shownRows({ ...list, rareShown }) : NO_ROWS,
    steps: list?.steps,
  });
  return useMemo(
    () =>
      list && {
        list,
        /** The shares asked for where the list's rows lack them (`useListShares`). */
        live,
        /** Whether `list` shows its rare rows (`showRare`). */
        rareShown,
      },
    [list, live, rareShown],
  );
}
