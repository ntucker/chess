import { useController, useSuspense } from '@data-client/react';
import { useNeedsStockfish } from '@/engine/demand';
import type { PgnResult } from '@/game/origin';
import { use, useEffect, useMemo, useReducer } from 'react';

import { useHeldState } from '@/context/inFront';
import type { FinalAnalysis } from '@/evaluation/evaluation';
import { clampPly } from '@/game/game';
import { type Color, dropMove, placeDrop, type Ply } from '@/game/replay';
import { guideList } from '@/lesson/guideList';
import type { LessonStretch } from '@/lesson/guides';
import { shownRows, verdictSearch } from '@/lesson/guidance';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { sideMarks } from '@/lesson/marks';
import { type GuideStretch, isPicking } from '@/lesson/openings';
import { type Candidate, opponentBand } from '@/lesson/select';
import { useAgainstPerson } from '@/lesson/useAgainstPerson';
import { useListSteps, useStepSources } from '@/lesson/useListSteps';
import { useRowVerdicts } from '@/lesson/useRowVerdicts';
import { lessonView } from '@/lesson/view';
import { useListShares } from '@/lichess/useListShares';
import { playedGuides, type SavedSetup } from '@/opportunity/saved';
import { personLesson } from '@/profile/lesson';
import { type SavedProgress, touched } from '@/progress/progress';
import {
  analysisError,
  type AnalysisSearch,
  getAnalysis,
  type PositionSearch,
  searchState,
  storedAnalyses,
  useSearch,
} from '@/resources/analysis';
import { type LessonId, LessonIndexContext, useGuidesOnceLoaded } from '@/resources/lesson';
import { useProfile } from '@/resources/profiles';
import { getProgress } from '@/resources/progress';
import { useSavedIn } from '@/resources/savedSetups';
import { useSettings } from '@/settings/SettingsProvider';

import { type JudgedLine, type Searches, sideLineOf } from './line';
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
import { judgingGuides } from './theory';

/** The review judges with Stockfish lite whatever the settings say, as lessons do. */
export const REVIEW_ENGINE = 'stockfish';

/** No guides, the same each render. */
const NO_GUIDES: readonly GuideStretch<LessonId>[] = [];

/** No rows to judge, the same each render. */
const NO_ROWS: readonly Candidate[] = [];

/** What the review is of. */
interface ReviewOf {
  /** The game's moves, from the starting position. */
  readonly moves: readonly Uci[];
  /** The learner's side: their moves are the moments, and the board shows it at the bottom. */
  readonly learner: Color;
  /**
   * The guides the game is compared with (`theory`), those it goes through
   * (`judgingGuides`), loaded: the same array while they stay.
   * Their moves as the lesson screen plays them (`playedGuides`: with the
   * learner's saved set-ups and the first moves of the other openings a
   * lesson was picked among) are book, never searched.
   */
  readonly guides: readonly LessonStretch[];
  /**
   * The lesson the address names, by id. Where the learner left the guide of
   * another, which the game's moves alone say it was in, is a moment to retry
   * only once they've studied that lesson (have a mark in it, `touched`).
   */
  readonly named?: LessonId;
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
 * const review = useReview({ moves, learner: 'black', guides, practice: true });
 * ```
 */
export function useReview({ moves, learner, guides, named, opensAt, practice, ended }: ReviewOf) {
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

  const index = use(LessonIndexContext);
  const savedIn = useSavedIn();
  // Each lesson as the game played it, as its screen plays it, after the openings where it began
  // in none of them. A game in no guide has nothing to compare with.
  const asPlayed = useMemo(
    () => (guides.length ? playedGuides(guides, savedIn, index, guides[0].lesson.side) : []),
    [guides, savedIn, index],
  );
  // The same for the side line offered, which can get to a guide the game never does. While its
  // lessons load, if they fail to, or if it gets to no guide, `shownReview` uses the game's.
  const offered = offeredLine(screen);
  const sideMoves = offered && sideLineOf(moves, ply, offered).moves;
  const judging = useMemo(
    () => (sideMoves ? judgingGuides(index, learner, named, moves, sideMoves) : NO_GUIDES),
    [index, learner, named, moves, sideMoves],
  );
  const sideGuides = useGuidesOnceLoaded(judging);
  const asTried = useMemo(
    () => sideGuides && playedGuides(sideGuides, savedIn, index, sideGuides[0].lesson.side),
    [sideGuides, savedIn, index],
  );
  // Read from the device, as the lesson's list reads it.
  const progress = useSuspense(getProgress);

  const searches: Searches = {
    analysis: (line) => storedAnalyses(ctrl, REVIEW_ENGINE, [line], state)[0],
    error: (line) => analysisError(ctrl, REVIEW_ENGINE, line, state),
  };
  const { view, judged, stepped, playedIn, tryLines, hiding, boardMove } = shownReview({
    moves,
    learner,
    practice,
    guides: asPlayed,
    sideGuides: asTried,
    studied: ({ id }) => id === named || touched(progress[id]),
    screen,
    searches,
  });
  const { moment } = view;

  // The same set until the positions change, though each analysis that lands lists them again.
  const hiddenKeys = [...hiding.positions.keys()].join('\n');
  const withheld = useMemo(
    () => (hiddenKeys ? new Set(hiddenKeys.split('\n')) : undefined),
    [hiddenKeys],
  );
  // None while hidden, so nothing is asked for its rows.
  const { shown: shownList, searches: listSearches } = useGuideList({
    moves: stepped.line.moves,
    plies: stepped.line.plies,
    ply: stepped.ply,
    before: stepped.line.final[stepped.ply - 1],
    lesson: view.hidden ? undefined : playedIn?.lesson,
    from: playedIn?.ply,
    shipped: playedIn?.shipped,
    saved: savedIn(playedIn?.shipped.id),
    learner,
    withheld,
    progress,
    rareAt: screen.rareAt,
  });

  const line = searchedLine();
  const searching: PositionSearch | undefined = line
    ? { search: REVIEW_ENGINE, line }
    : listSearch();
  useSearch(searching?.search, searching?.line ?? null);
  /**
   * The position the review's own search is of: a try waiting for its search, then the
   * side line's move shown and the rest of its moves still waiting, as the
   * learner waits for them; else the next of the game's (`nextSearch`); none once
   * every move is judged, when the guide's list may search (`listSearch`).
   */
  function searchedLine() {
    if (moment.searching !== undefined) return tryLines[moment.searching];
    const { game: played, side } = judged;
    const forSide = side && sideSearch(searchedOf(side), ply, onLine ? stepped.ply : undefined);
    if (side && forSide !== undefined) return side.lines[forSide];
    const next = nextSearch({ ...searchedOf(played), learner, dwelt: screen.dwelt });
    return next === undefined ? undefined : played.lines[next];
  }

  /**
   * The search the guide's list at the move shown needs for its verdicts,
   * as the lesson judges its list (`verdictSearch`): first the position
   * itself, which a book move there doesn't need searched in full, then
   * what its rows need.
   */
  function listSearch(): PositionSearch | undefined {
    if (!shownList) return undefined;
    const { list, rareShown } = shownList;
    const at = stepped.ply - 1;
    const from = stepped.line.lines[at];
    const stateOf = (search: AnalysisSearch, line: readonly Uci[]) =>
      searchState(ctrl, search, line, state);
    if (!stepped.line.final[at]) {
      return stateOf(REVIEW_ENGINE, from) === 'failed'
        ? undefined
        : { search: REVIEW_ENGINE, line: from };
    }
    return verdictSearch(
      { ...list, pointedMove: screen.pointed },
      {
        line: from,
        searches: listSearches,
        rareShown,
        // The review's own searches are done (`nextSearch`), and the position's is final.
        ready: true,
        stateOf,
      },
    );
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
      hiddenNext: !screen.board && hiding.toRetry.has(ply),
    });
  }
  function instead(uci: Uci) {
    const back = gameBack(screen);
    dispatch({
      type: 'instead',
      uci,
      hiddenNext: back !== undefined && hiding.toRetry.has(back),
    });
  }
  /** Shows the `at`th move of the side line offered. */
  const toSide = (at: number) => dispatch({ type: 'side', at });
  /** Searches the position after `line` again, whose search gave up. */
  const searchAgain = (line: readonly Uci[]) =>
    void ctrl.invalidate(getAnalysis, REVIEW_ENGINE, line);
  return {
    ...view,
    visited: screen.visited,
    dwelt: screen.dwelt,
    ended,
    drag: {
      ...view.drag,
      /**
       * Plays what a drop on the board plays: on a retry, the learner's try (`play`); else the
       * side to move plays on (`explore`), and the side that played the board's move plays
       * another in its place (`instead`), from the position before it.
       */
      drop(from: string, to: string) {
        const { current } = view;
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
     * Searches again the positions the label of the move the board shows needs whose search gave
     * up (`failure`); the move waits again meanwhile, and so does each accuracy.
     */
    tryAgain: () => stepped.line.lostLines(stepped.ply).forEach(searchAgain),
  };
}

/** What the search order reads of a line judged so far (`nextSearch`, `sideSearch`). */
const searchedOf = ({ judged, book, analyses, failed }: JudgedLine) => ({
  moves: judged,
  book,
  analyses,
  failed,
});

/** A review on a page: what `useReview` returns. */
export type Review = ReturnType<typeof useReview>;

/**
 * The guide's list in the position a move was played from, as the lesson
 * lists it there (`guideList`), for the `ply`th of `moves` (from 1), the
 * game's or a side line's: its rows judged by Stockfish (`useRowVerdicts`,
 * from `before`, that position's final analysis), said what they do for the
 * opportunities of the `shipped` lesson and the learner's `saved` set-ups
 * (`useListSteps`; the set-up finder runs only in the lesson, so its unsaved
 * finds are left out), and marked by the learner's `progress` in every lesson
 * of its side, its rare rows shown where it lists the position `rareAt`. None at the start, without a
 * `lesson` (as the lesson screen plays it: `playedGuides`), or where the
 * guide lists nothing. It says nothing yet of a move that leads to one of the
 * `withheld` positions (`useListSteps`).
 * With it, the `searches` its rows need first (`verdictSearch`).
 */
function useGuideList({
  lesson,
  from,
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
  /** The ply the game came into the lesson at (`LessonStretch`). */
  readonly from?: number;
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
  // The person played against is no rival of the other side's lesson: its rivals are the learner.
  const profile = useProfile(lesson?.side === learner ? settings.profile : undefined);
  // The position the move was played in, `plies[at]`, and the moves to it.
  const at = Math.max(ply - 1, 0);
  const line = useMemo(() => moves.slice(0, at), [moves, at]);
  const guideView = useMemo(
    () =>
      lesson && ply > 0
        ? lessonView({ lesson, from, line, ply: line.length, opponent })
        : undefined,
    [lesson, from, ply, line, opponent],
  );
  const view = useAgainstPerson(guideView, line, { lesson, opponent, profile, listed: true });
  const picking = !!lesson && isPicking(index, lesson.side, line);
  const counted = shipped && profile ? personLesson(shipped, profile.games) : shipped;
  const sources = useStepSources(counted, counted && opponentBand(counted, opponent), saved);
  const { steps, stepRows } = useListSteps({
    view,
    line,
    mode: 'explore',
    picking,
    sources,
    withheld,
  });
  const side = lesson?.side ?? learner;
  const sideProgress = useMemo(() => sideMarks(progress, index, side), [progress, index, side]);
  const { verdicts, searches } = useRowVerdicts({
    line,
    rows: view ? [...view.candidates, ...stepRows] : NO_ROWS,
    analysis: before,
    mover: plies[at].turn,
    side: learner,
  });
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
            progress: sideProgress,
            verdicts,
            played: moves[at],
            steps,
            stepRows,
            person: profile?.name,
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
      sideProgress,
      verdicts,
      moves,
      at,
      steps,
      stepRows,
      profile,
    ],
  );
  const rareShown = list !== undefined && list.position === rareAt;
  const live = useListShares({
    line,
    opponent,
    picking,
    stepsReady: sources !== undefined,
    rows: list ? shownRows({ ...list, rareShown }) : NO_ROWS,
    steps: list?.steps,
    theirs: list?.theirs,
  });
  const shown = useMemo(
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
  return { shown, searches };
}
