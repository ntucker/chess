import { type Controller, type State, useController, useSuspense } from '@data-client/react';
import { useNeedsStockfish } from '@/engine/demand';
import type { PgnResult } from '@/game/origin';
import { use, useEffect, useMemo, useReducer } from 'react';

import type { BookLabel } from '@/analysis/quality';
import { useHeldState } from '@/context/inFront';
import { type FinalAnalysis, finalOnly } from '@/evaluation/evaluation';
import { clampPly } from '@/game/game';
import { captures } from '@/game/material';
import {
  analyze,
  type Color,
  dropMove,
  legalMoveCounts,
  placeDests,
  placeDrop,
  type Ply,
  replay,
} from '@/game/replay';
import { guideList } from '@/lesson/guideList';
import { shownRows, verdictSearch } from '@/lesson/guidance';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { isPicking } from '@/lesson/openings';
import { bookMoves, bookMovesAt, type Candidate, lineKeys, opponentBand } from '@/lesson/select';
import { useListSteps, useStepSources } from '@/lesson/useListSteps';
import { useRowVerdicts } from '@/lesson/useRowVerdicts';
import { lessonView } from '@/lesson/view';
import { useListShares } from '@/lichess/useListShares';
import { playedLesson, type SavedSetup } from '@/opportunity/saved';
import { touched, type SavedProgress } from '@/progress/progress';
import {
  analysisError,
  type AnalysisSearch,
  getAnalysis,
  type PositionSearch,
  searchState,
  storedAnalyses,
  useSearch,
} from '@/resources/analysis';
import { LessonIndexContext } from '@/resources/lesson';
import { getProgress } from '@/resources/progress';
import { useSavedSetups } from '@/resources/savedSetups';
import { useSettings } from '@/settings/SettingsProvider';

import { gameAccuracy } from './accuracy';
import { nextSearch, sideSearch } from './order';
import { movesGivenUp } from './refine';
import { compareMove } from './comparison';
import { guideAnswer, type HiddenUntil, hiddenUntil, momentAt } from './retry';
import { labelPositions, lostPosition, moments, nextMoment, reviewMoves, tally } from './review';
import {
  DWELL_MS,
  gameBack,
  type ReviewScreen,
  reviewedGame,
  reviewReducer,
  sideAt,
  startReview,
} from './screen';
import { gameTheory, learnerLeft } from './theory';

/** The review judges with Stockfish lite whatever the settings say, as lessons do. */
export const REVIEW_ENGINE = 'stockfish';

/** No book moves at a position, the same each render, like `NO_VERDICTS` in src/lesson/guidance.ts. */
const NO_BOOK: ReadonlyMap<Uci, BookLabel> = new Map();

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
  const { ply, dwelt } = screen;
  // Onto or off a side line, the board rests on its ply afresh: stepping onto one clears the rest.
  const lineAt = sideAt(screen);
  const onLine = lineAt !== undefined;
  useEffect(() => {
    const timer = setTimeout(() => dispatch({ type: 'dwell', ply }), DWELL_MS);
    return () => clearTimeout(timer);
  }, [ply, onLine]);

  // Kept by hand: the compiler doesn't keep `plies` past `useSearch`, and what each move gives
  // up (a search of every capture) and each position's legal moves should be worked out once a
  // game, not each render.
  const plies = useMemo(() => replay(moves), [moves]);
  const givenUp = useMemo(() => movesGivenUp(plies), [plies]);
  const legal = useMemo(() => legalMoveCounts(plies), [plies]);
  const keys = useMemo(() => lineKeys(moves), [moves]);
  const index = use(LessonIndexContext);
  const saved = useSavedSetups(lesson?.id);
  // The lesson as the game played it, as its screen plays it (`playedLesson`).
  const asPlayed = useMemo(
    () => lesson && playedLesson(lesson, saved, index),
    [lesson, saved, index],
  );
  // Compared with the lesson as played, as the book labels and the guide's list are.
  const theory = useMemo(
    () => (asPlayed ? gameTheory(asPlayed, moves, keys) : undefined),
    [asPlayed, moves, keys],
  );
  // The side line offered: the one the board shows, or the one from the game's position shown.
  const sideFrom = onLine || (!screen.board && screen.lines.has(ply)) ? ply : undefined;
  const sideGame = useSideGame(
    moves,
    sideFrom,
    sideFrom === undefined ? undefined : screen.lines.get(sideFrom),
  );

  const store = { ctrl, state };
  const played = judgeLine(store, asPlayed, { line: moves, plies, givenUp, legal, keys });
  const { lines, book, analyses, final, failed, judged } = played;
  // Read from the device, as the lesson's list reads it.
  const progress = useSuspense(getProgress);
  const studied = lesson && (!guessed || touched(progress[lesson.id]));
  const leftAt = theory && studied ? learnerLeft(theory, learner, book) : undefined;
  // The board's ply after each moment's move.
  const shownMoments = moments(judged, learner, leftAt).map((move) => move + 1);

  /**
   * The positions whose answer has been shown, by Show best or a try that passed at a move from
   * there. Each counts for the position: a game that comes back to it shows the answer there too.
   */
  const answered = new Set(
    [...screen.shown, ...screen.tries.keys()]
      .filter((at) => momentOf({ ...screen, ply: at, board: undefined }).moment.revealed)
      .map((at) => keys[at - 1]),
  );
  /** Until when the game's move `n` hides the other moves from its position (`hiddenUntil`). */
  const hiddenAt = (n: number) =>
    practice && judged[n]?.mover === learner && !answered.has(keys[n])
      ? hiddenUntil(judged[n], leftAt, final[n])
      : undefined;
  /**
   * The positions whose answer a move of the game still hides, each with until when for any other
   * move played from there: a side line's that comes to it another way, or the game's own.
   */
  const hiddenIn = new Map(
    moves.flatMap((_, n) => {
      const until = hiddenAt(n);
      return until ? [[keys[n], until === 'until retry' ? 'until found' : until] as const] : [];
    }),
  );
  // The same set until the positions change, though each analysis that lands makes `hiddenIn` again.
  const hiddenKeys = [...hiddenIn.keys()].join('\n');
  const withheld = useMemo(
    () => (hiddenKeys ? new Set(hiddenKeys.split('\n')) : undefined),
    [hiddenKeys],
  );

  /** Whether the game's next move from `at` is a moment to retry whose answer is still hidden. */
  const hiddenNextAt = (at: number) => hiddenAt(at) === 'until retry';

  // The moment shown: its tries, judged on the analyses after each.
  const { moment, tryLines, tryErrors } = momentOf({
    ...screen,
    shown: answered.has(keys[ply - 1]) ? new Set(screen.shown).add(ply) : screen.shown,
  });
  /** The moment `view` shows, with its tries' lines and why each one's search gave up. */
  function momentOf(view: Pick<ReviewScreen, 'ply' | 'tries' | 'shown' | 'board'>) {
    const at = view.ply;
    const before = at > 0 ? lines[at - 1] : [];
    const tried = (view.tries.get(at) ?? []).map((uci) => [...before, uci]);
    const triedErrors = tried.map((line) => analysisError(ctrl, REVIEW_ENGINE, line, state));
    return {
      moment: momentAt({
        game: played.input,
        moves: judged,
        learner,
        practice,
        leftAt,
        book: at > 0 ? played.bookAt(at - 1) : NO_BOOK,
        // The guide's move is the answer only where the learner left it.
        guide: asPlayed && at > 0 && at - 1 === leftAt ? guideAnswer(asPlayed, before) : undefined,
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
      ? { from: sideFrom, ...sideGame, ...judgeLine(store, asPlayed, sideGame) }
      : undefined;
  // While the board shows it: the side line, with its move shown and that move's ply from the start.
  const onSide =
    offered && lineAt !== undefined
      ? { ...offered, at: lineAt, shown: offered.from + lineAt }
      : undefined;

  // The move shown, the game's or the side line's, and the position it was played from.
  const listed = onSide
    ? {
        moves: onSide.line,
        plies: onSide.plies,
        keys: onSide.keys,
        ply: onSide.shown,
        before: onSide.final[onSide.shown - 1],
      }
    : { moves, plies, keys, ply, before: final[ply - 1] };
  const hidden: HiddenUntil | undefined =
    moment.hidden ?? hiddenIn.get(listed.keys[listed.ply - 1]);
  // None while hidden, so nothing is asked for its rows.
  const { shown: shownList, searches: listSearches } = useGuideList({
    ...listed,
    lesson: hidden ? undefined : asPlayed,
    shipped: lesson,
    saved,
    learner,
    withheld,
    progress,
    rareAt: screen.rareAt,
  });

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

  const current = analyze(shownPlies[shownAt]);
  // The position the move card's moves are played from: before the board's move.
  const pointedFrom = onSide ? onSide.plies[onSide.shown - 1].fen : plies[ply - 1]?.fen;
  const retrying = moment.board === 'retry';
  // What the side that played the board's move may play in its place; none on a retry, whose
  // board is already back before the move, or before the game's first move.
  const boardMove =
    retrying || pointedFrom === undefined || !current.move
      ? undefined
      : { before: pointedFrom, move: current.move };
  const placed = boardMove && placeDests(boardMove.before, current.fen, boardMove.move);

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

  /**
   * The search the guide's list at the move shown needs for its verdicts,
   * as the lesson judges its list (`verdictSearch`): first the position
   * itself, which a book move there doesn't need searched in full, then
   * what its rows need.
   */
  function listSearch(): PositionSearch | undefined {
    if (!shownList) return undefined;
    const { list, rareShown } = shownList;
    const from = listed.moves.slice(0, listed.ply - 1);
    const stateOf = (search: AnalysisSearch, line: readonly Uci[]) =>
      searchState(ctrl, search, line, state);
    if (!listed.before) {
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
      hiddenNext: !screen.board && hiddenNextAt(ply),
    });
  }
  function instead(uci: Uci) {
    const back = gameBack(screen);
    dispatch({ type: 'instead', uci, hiddenNext: back !== undefined && hiddenNextAt(back) });
  }
  /** Shows the `at`th move of the side line offered. */
  const toSide = (at: number) => dispatch({ type: 'side', at });
  const accuracy = (color: Color) => gameAccuracy(judged, final, book, color, failed);
  return {
    plies,
    ended,
    /** The position the board shows (`shownLine`), with what the board needs (`analyze`). */
    current,
    /**
     * Who may drag on the board, where, and what a drop plays: on a retry, the learner's try
     * (`play`); else the side to move plays on (`explore`), and the side that played the board's
     * move plays another in its place (`instead`), from the position before it (`placeDests`).
     */
    drag: {
      movableColor: retrying ? learner : placed ? ('both' as const) : current.turn,
      dests: { ...current.dests, ...placed },
      drop(from: string, to: string) {
        if (from in current.dests) {
          const uci = dropMove(current.fen, from, to);
          if (uci) (retrying ? play : explore)(uci);
        } else if (boardMove) {
          const uci = placeDrop(boardMove.before, boardMove.move, from, to);
          if (uci) instead(uci);
        }
      },
    },
    /** What each side is up and has taken by the position the board shows (`captures`). */
    captures: captures(shownPlies, shownAt),
    /** The moves to the position the board shows: the game's to `ply`, at a moment its retry's, or the side line's. */
    shownLine,
    /** The position the move card's moves are played from, which a row pointed at previews a move on, and `instead` plays them on. */
    pointedFrom,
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
        comparison: compareMove(
          onSide.input,
          onSide.shown,
          learner,
          onSide.bookAt(onSide.shown - 1),
        ),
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
    /** Until when the move the board shows, the game's or the side line's, keeps the other moves from its position hidden. */
    hidden,
    /** The game's move shown beside Stockfish's top moves there (`compareMove`); none at the start. */
    comparison:
      ply > 0 ? compareMove(played.input, ply, learner, played.bookAt(ply - 1)) : undefined,
    /**
     * The game against the lesson's guide: where it stopped following it
     * (`gameTheory`) and the move shown's `GuideStep` (none at the start).
     * None without a guide to compare with.
     */
    theory: theory && {
      departure: theory.departure,
      step: ply > 0 ? theory.steps[ply - 1] : undefined,
    },
    /** The guide's list where the move the board shows, the game's or the side line's, was played (`useGuideList`). */
    guideList: shownList,
    /** Each side's accuracy (`gameAccuracy`). */
    accuracy: { white: accuracy('white'), black: accuracy('black') },
    goto,
    point: (uci?: Uci) => dispatch({ type: 'point', uci }),
    /** Shows or hides the rare rows of the guide's list at the move shown (`guideList`). */
    showRare: (shown: boolean) =>
      dispatch({ type: 'rare', at: shown ? shownList?.list.position : undefined }),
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
  /** Each position's key (`lineKeys`). */
  readonly keys: readonly string[];
}

/**
 * `line`'s moves judged from what the store holds, as `reviewMoves` judges
 * them: the game's, or the side line's, whose positions up to where it left
 * the game are the game's own in the store.
 */
function judgeLine(
  { ctrl, state }: Store,
  lesson: Lesson | undefined,
  { line, plies, givenUp, legal, keys }: Line,
) {
  // The moves before each position: `lines[n]` leads to `plies[n]`.
  const lines = plies.map((_, n) => line.slice(0, n));
  const book = lesson ? bookMoves(lesson, line, keys) : [];
  const analyses = storedAnalyses(ctrl, REVIEW_ENGINE, lines, state);
  const final = analyses.map(finalOnly);
  // Why each position's search gave up, where one did.
  const errors = lines.map((at) => analysisError(ctrl, REVIEW_ENGINE, at, state));
  const failed = new Set(errors.flatMap((error, n) => (error ? [n] : [])));
  const input = { plies, book, legal, analyses: final, failed, givenUp, reached: analyses };
  const judged = reviewMoves(input);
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
    /** The line as `reviewMoves` judged it. */
    input,
    /** The guide's book moves at `plies[ply]`, with their labels (`bookMovesAt`). */
    bookAt: (ply: number) => (lesson ? bookMovesAt(lesson, keys[ply]) : NO_BOOK),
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
    return {
      line,
      plies,
      givenUp: movesGivenUp(plies),
      legal: legalMoveCounts(plies),
      keys: lineKeys(line),
    };
  }, [moves, from, played]);
}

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
 * With it, the `searches` its rows need first (`verdictSearch`).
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
  const rareShown = list !== undefined && list.position === rareAt;
  const live = useListShares({
    line,
    opponent,
    picking,
    stepsReady: sources !== undefined,
    rows: list ? shownRows({ ...list, rareShown }) : NO_ROWS,
    steps: list?.steps,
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
