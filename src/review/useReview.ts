import { useController, useSuspense } from '@data-client/react';
import { useNeedsStockfish } from '@/engine/demand';
import type { PgnResult } from '@/game/origin';
import { use, useEffect, useMemo, useReducer } from 'react';

import { useHeldState } from '@/context/inFront';
import type { FinalAnalysis } from '@/evaluation/evaluation';
import { clampPly } from '@/game/game';
import { type Color, dropMove, placeDrop, type Ply } from '@/game/replay';
import { facingRows } from '@/lesson/facing';
import { guideList } from '@/lesson/guideList';
import { bookMovesAt, type GameGuides, shownLesson } from '@/lesson/guides';
import { shownRows, verdictSearch } from '@/lesson/guidance';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { sideMarks } from '@/lesson/marks';
import type { Candidate } from '@/lesson/select';
import { useAgainstPerson } from '@/lesson/useAgainstPerson';
import { useListSteps, useStepSources } from '@/lesson/useListSteps';
import { useRowVerdicts } from '@/lesson/useRowVerdicts';
import { lessonView, withFacing } from '@/lesson/view';
import { useListShares } from '@/lichess/useListShares';
import { useOpponent } from '@/opponent/useOpponent';
import { type SavedSetup } from '@/opportunity/saved';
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
import {
  type LessonId,
  LessonIndexContext,
  useFacingGuides,
  useGuidesOnceLoaded,
} from '@/resources/lesson';
import { usePlayedPerson } from '@/resources/profiles';
import { getProgress } from '@/resources/progress';
import { useGuidesPlayed, useSavedIn } from '@/resources/savedSetups';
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
   * (`judgingGuides`), loaded: the same object while they stay.
   * Their moves as the lesson screen plays them (`playedGuides`: with the
   * learner's saved set-ups) are book, never searched.
   */
  readonly guides: GameGuides;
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
  // Each lesson as its screen plays it.
  const { played: own } = useGuidesPlayed(guides, savedIn);
  // The same for the side line offered, which can get to a guide the game never does.
  const offered = offeredLine(screen);
  const sideMoves = offered && sideLineOf(moves, ply, offered).moves;
  const judging = useMemo(
    () => sideMoves && judgingGuides(index, learner, named, moves, sideMoves),
    [index, learner, named, moves, sideMoves],
  );
  const sideGuides = useGuidesOnceLoaded(judging, guides);
  const { played: tried } = useGuidesPlayed(sideGuides ?? guides, savedIn);
  // Read from the device, as the lesson's list reads it.
  const progress = useSuspense(getProgress);

  const searches: Searches = {
    analysis: (line) => storedAnalyses(ctrl, REVIEW_ENGINE, [line], state)[0],
    error: (line) => analysisError(ctrl, REVIEW_ENGINE, line, state),
  };
  const { view, judged, stepped, tryLines, hiding, boardMove } = shownReview({
    moves,
    learner,
    practice,
    guides: own,
    sideGuides: sideGuides && tried,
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
    hidden: view.hidden !== undefined,
    gameGuides: (stepped.line === judged.side && sideGuides) || guides,
    savedIn,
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
 * opportunities of the lesson as shipped and the learner's saved set-ups in it
 * (`useListSteps`; the set-up finder runs only in the lesson, so its unsaved
 * finds are left out), and marked by the learner's `progress` in every lesson
 * of its side, its rare rows shown where it lists the position `rareAt`. The
 * guides are those of `gameGuides` there, as the lesson screen plays them
 * (`playedGuides`). None at the start, while `hidden`, until the guide has loaded,
 * or where it lists nothing. It says nothing yet of a move that leads to one of the
 * `withheld` positions (`useListSteps`).
 * With it, the `searches` its rows need first (`verdictSearch`).
 */
function useGuideList({
  hidden,
  gameGuides,
  savedIn,
  moves,
  plies,
  ply,
  learner,
  before,
  withheld,
  progress,
  rareAt,
}: {
  readonly hidden: boolean;
  readonly gameGuides: GameGuides;
  readonly savedIn: (id: string) => readonly SavedSetup[];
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
  const opponent = useOpponent();
  // The position the move was played in, `plies[at]`, and the moves to it.
  const at = Math.max(ply - 1, 0);
  const { shipped: beside, played } = useGuidesPlayed(gameGuides, savedIn, at);
  const guides = hidden ? undefined : played;
  const lesson = guides && shownLesson(guides, at);
  const shipped = shownLesson(beside, at) ?? beside.openings;
  // The person played against is no rival of the other side's lesson: its rivals are the learner.
  const profile = usePlayedPerson(lesson?.side === learner ? settings.profile : undefined);
  const line = useMemo(() => moves.slice(0, at), [moves, at]);
  const facing = useFacingGuides(gameGuides.path, moves, !hidden);
  const guideView = useMemo(() => {
    if (!guides || !lesson || ply === 0) return undefined;
    return lessonView({ lesson, through: guides, line, ply: at, opponent });
  }, [guides, lesson, ply, line, at, opponent]);
  const againstView = useAgainstPerson(guideView, line, { opponent, profile, listed: true });
  const view = useMemo(() => againstView && withFacing(againstView, facing), [againstView, facing]);
  const picking = !!guides?.path.steps[at].picking;
  const sources = useStepSources({
    shipped,
    guides: beside,
    ply: at,
    person: profile,
    opponent,
    savedIn,
  });
  const { steps, stepRows } = useListSteps({
    view: againstView,
    line,
    mode: 'explore',
    picking,
    sources,
    withheld,
  });
  const facingShown = useMemo(
    () => facingRows(view, [...(view?.candidates ?? []), ...stepRows]),
    [view, stepRows],
  );
  const side = lesson?.side ?? learner;
  const sideProgress = useMemo(() => sideMarks(progress, index, side), [progress, index, side]);
  const { verdicts, searches } = useRowVerdicts({
    line,
    rows: view ? [...view.candidates, ...stepRows, ...facingShown] : NO_ROWS,
    analysis: before,
    mover: plies[at].turn,
    side: learner,
  });
  const list = useMemo(
    () =>
      guides && lesson && view
        ? guideList({
            lesson,
            index,
            view,
            learner,
            opponent,
            picking,
            switches: settings,
            progress: sideProgress,
            verdicts,
            played: moves[at],
            steps,
            stepRows,
            facingRows: facingShown,
            book: bookMovesAt(guides, at),
            person: profile,
          })
        : undefined,
    [
      guides,
      lesson,
      view,
      index,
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
      facingShown,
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
        /** The shares asked for where the guides don't count all the list's rows (`useListShares`). */
        live,
        /** Whether `list` shows its rare rows (`showRare`). */
        rareShown,
      },
    [list, live, rareShown],
  );
  return { shown, searches };
}
