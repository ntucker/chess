/**
 * The lesson screen's wiring: a game against the guide-first opponent, the
 * facts about the position on the board, what the learner points at (a
 * candidate, by its list row or a piece dragged or clicked, and a note on
 * the idea card), an idea playing back, the mode (Explore or Practice),
 * the learner's progress marks, Stockfish's best move and top three in
 * Explore with its verdict on each candidate, the reply that punishes a
 * mistake, and the board. Where the opponent plays its own moves
 * (`opponentPlays`) the learner moves their own side; elsewhere, either.
 */
import { useController, useSuspense } from '@data-client/react';
import { use, useCallback, useDeferredValue, useEffect, useMemo, useRef } from 'react';

import { type EngineVerdict, engineVerdict } from '@/analysis/quality';
import type { Square } from '@/board/drawing';
import type { Drag } from '@/board/pointer';
import type { BoardProps } from '@/components/Board';
import { haptic } from '@/components/haptics';
import { useHeldState } from '@/context/inFront';
import { useNeedsStockfish } from '@/engine/demand';
import { dropMove, parsePositionKey } from '@/game/replay';
import { type GameStore, useGame, useShownLine } from '@/game/useGame';
import { finalOnly, isFinal } from '@/evaluation/evaluation';
import {
  analysisError,
  storedAnalyses,
  useAnalysis,
  useFinalAnalyses,
  useSearch,
} from '@/resources/analysis';
import { payoffReplies } from '@/opportunity/cue';
import { useLichessShares } from '@/lichess/useLichessShares';
import { gameOpponent, useWarmOpponent } from '@/resources/opponent';
import { hasMark, UNTOUCHED } from '@/progress/progress';
import { LessonIndexContext } from '@/resources/lesson';
import { addMark, getProgress } from '@/resources/progress';
import { useSettings } from '@/settings/SettingsProvider';

import { boardPress, boardSelect, lessonBoard } from './board';
import { linePlace } from './cleanRun';
import { ideaPlayback } from './drawings';
import {
  cueActs,
  guidance,
  type LessonMode,
  listedEngineMoves,
  listsOpportunities,
  listsOtherSteps,
  notePlayback,
  type PlayedBack,
  stepRows,
  topMistakes,
  verdictSearch,
} from './guidance';
import type { Lesson, PositionKey, Uci } from './lesson';
import type { BoardNote } from './mistakes';
import { walkTraps } from './guideWalk';
import { walkImpliedEnds } from './impliedEnds';
import { earnedMark, openingMarks, rowMarks, steering } from './marks';
import { isPicking, pickingMoves } from './openings';
import { lessonOpponent } from './opponent';
import {
  guidePlace,
  type OpportunityGuide,
  opportunitySteps,
  type StepSources,
  type TrapStep,
  withChances,
} from './opportunityGuide';
import { keptOpportunities, lessonOpportunities } from './opportunities';
import { samePointer } from './peek';
import { beforeSideMoves, moveKinds, opponentPlays } from './practice';
import type { ScreenStore } from './screen';
import {
  bookMoves,
  type Candidate,
  engineCandidates,
  explorerBand,
  sharesShown,
  withLiveShares,
} from './select';
import { lessonView, type NotePlace, type OpportunityPreview, type Pointer, preview } from './view';

/** No moves that serve an opportunity, the same each render. */
const NO_STEPS: ReadonlyMap<Uci, TrapStep> = new Map();

/** How long each board of a playback shows before the next. */
const PLAYBACK_STEP_MS = 1100;

/** How long one slice of working out where the lesson's lines end runs before a frame can draw. */
const LINE_END_SLICE_MS = 8;

/** An idea playing back on the board: its note on the idea card, and the board it is on. */
export interface Playing {
  readonly note: BoardNote;
  /** The idea of `note` the boards play. */
  readonly idea: PlayedBack;
  /** Which board: 0 is where the idea starts. */
  readonly step: number;
  /** How many boards it steps through. */
  readonly steps: number;
}

/** The idea card's play-through controls (see `ideaPlayback`). */
export interface Playback {
  readonly playing?: Playing;
  /** Which kind of idea of `note` can play back now, if any. */
  readonly playable: (note: NotePlace) => PlayedBack['type'] | undefined;
  /** Plays `note`'s idea from its start, one board after another; nothing unless `playable`. */
  readonly play: (note: NotePlace) => void;
  /** Shows the playing idea's board `step`, and stops stepping by itself. */
  readonly goto: (step: number) => void;
  readonly stop: () => void;
}

/**
 * The lesson `explored` played on the board, the game held in `store` and
 * the screen's mode and previews in `screen`. The start position,
 * and the moves the openings share after it, are where the learner picks the
 * opening (src/lesson/openings.ts): nobody replies there, so the learner
 * plays each move whoever's turn it is.
 * While `pending`, the game has moved on to a lesson still loading and the
 * store holds the one shown, so the learner can't move or preview a move.
 * While `playedThrough`, the board holds all of an imported game: nobody
 * replies, so it stays that game, though the learner may play on.
 * With an opportunity's guide open (`opened`), `walk` is its walk
 * (`guideWalk`): a Practice run plays it in the lesson's place, and Explore
 * marks its positions seen. In Explore the candidate list tells what each
 * move does for the opened guide's trap and for the other opportunities
 * (`steps`), listing those moves nothing else lists.
 */
export function useLesson(
  explored: Lesson,
  store: GameStore,
  screen: ScreenStore,
  {
    pending,
    playedThrough = false,
    walk,
    opened,
    stepSources,
  }: {
    readonly pending: boolean;
    readonly playedThrough?: boolean;
    readonly walk?: Lesson;
    /** The opened opportunity's guide. */
    readonly opened?: OpportunityGuide;
    /** Where the other opportunities' steps come from, once a lesson is picked. */
    readonly stepSources?: StepSources;
  },
) {
  const [{ mode: modeState, peek, rareKey }, dispatch] = screen;
  const { mode } = modeState;
  const lesson = mode === 'practice' && walk ? walk : explored;
  const ctrl = useController();
  const settings = useSettings();
  const { opponent } = settings;
  // Moves are labelled by Stockfish whatever judges the bar: Maia's judgement
  // could call a book move a mistake. So Stockfish runs while this is in front.
  useNeedsStockfish();
  // Where the lesson's lines end (`impliedEnds`), worked out a slice at a
  // time between frames, so the board finds it done when it gets there.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slice = () => {
      const until = performance.now() + LINE_END_SLICE_MS;
      if (walkImpliedEnds(lesson, () => performance.now() < until)) timer = setTimeout(slice);
    };
    timer = setTimeout(slice);
    return () => clearTimeout(timer);
  }, [lesson]);
  const everyProgress = useSuspense(getProgress);
  const progress = everyProgress[lesson.id] ?? UNTOUCHED;
  // The opponent replies only where `opponentPlays` says; elsewhere the learner picks its move.
  // In a clean Practice run the opponent steers to lines not yet passed, so
  // runs with auto play on can pass every row, not only its most played replies.
  const [{ moves, ply: shownPly }] = store;
  const shownLine = useShownLine(store);
  // Where the openings are picked, nobody replies: the learner plays both sides.
  const index = use(LessonIndexContext);
  const picking = isPicking(index, lesson.side, shownLine);
  // Warm once a line picks the opening, so it's ready before the guide runs
  // out, even with auto play off for now. Not while the openings are picked,
  // where nobody replies: the start page doesn't download Maia's network
  // (1 MB). So a first move that leaves every lesson starts that load, and
  // the opponent's first reply waits on it.
  useWarmOpponent(picking ? undefined : opponent);
  const view = useMemo(
    () => lessonView({ lesson, line: moves, ply: shownPly, opponent }),
    [lesson, moves, shownPly, opponent],
  );
  const acts = useMemo(() => cueActs(view, mode, picking), [view, mode, picking]);
  // Through the payoff the opponent plays the line's moves.
  const payoffCue = acts?.payoff === 'playing' ? acts.cue : undefined;
  const payoff = useMemo(() => payoffCue && payoffReplies(payoffCue), [payoffCue]);
  const opponentMoves = !playedThrough && opponentPlays(mode, settings.auto, store[0], picking);
  const rival = opponentMoves
    ? lessonOpponent(
        lesson,
        opponent,
        gameOpponent(ctrl, opponent),
        // A guide's runs, which play its walk, take a trap's boards one after another.
        steering(
          lesson,
          progress,
          modeState,
          lesson === walk ? () => walkTraps(walk) : undefined,
        ) ?? payoff,
      )
    : undefined;
  const book = useMemo(() => bookMoves(lesson, moves), [lesson, moves]);
  const game = useGame(store, rival, {
    side: lesson.side,
    judge: 'stockfish',
    book,
  });
  const { ply, plies, current } = game;
  // The store drops a move made while a lesson loads, so the board offers
  // none: chessground would show the dropped move until the lesson arrived.
  const canMove = game.canMove && !pending;
  // A move played before the learner's first starts a Practice run
  // (`modeReducer`); the moves that pick the opening are no move of theirs.
  const picks = useMemo(() => pickingMoves(index, lesson.side, moves), [index, lesson.side, moves]);
  const startsRun = beforeSideMoves(plies, lesson.side, ply, picks);
  const kinds = moveKinds(plies, lesson.side, book, picks);
  // A Practice run counts the game's moves as the screen gets them, whoever
  // played them and however many landed at once.
  if (modeState.mode === 'practice') {
    // A guide opened or closed: the run follows another walk, which judges moves its own way.
    if (modeState.walk !== walk) dispatch({ type: 'walkChanged', walk, line: moves, kinds });
    else if (modeState.line !== moves) {
      dispatch({ type: 'moved', from: modeState.line, line: moves, kinds });
    }
  }
  // A row that leaves the list (played, or stepped away from) never reports
  // a hover-out or blur, so a peek ends when the board moves on; otherwise
  // stepping back would preview that row again. Shown rare rows end too, so
  // each position's list starts with them hidden.
  const { key } = view;
  const stale = (at?: PositionKey) => at !== undefined && at !== key;
  if (stale(peek?.key) || stale(rareKey)) dispatch({ type: 'board', key });
  const rareShown = rareKey === key;

  // Progress: the board's position earns its mark once it shows, and the
  // candidate rows show what is earned below them. An effect, since a
  // position shows by many events (a move, a step, the opponent's reply, a
  // mode change), and showing it is what earns the mark. Where the openings
  // are picked earns none: its rows are other lessons' (below).
  // In Explore, a guide's position past the lesson's lines is the walk's.
  const place = view.place === 'beyond' && walk ? linePlace(walk, key) : view.place;
  const earned = picking ? undefined : earnedMark(place, modeState);
  useEffect(() => {
    // addMark keeps a mark already there; checking first skips the request.
    if (earned && !hasMark(progress, earned, key)) {
      // Saving can't fail beyond storage being blocked, which addMark already allows for.
      ctrl.fetch(addMark, { lesson: lesson.id, mark: earned, key }).catch(() => {});
    }
  }, [ctrl, earned, key, lesson.id, progress]);
  // Where the openings are picked, each row is marked from its lessons'
  // progress and the line ends the index lists, so no lesson loads for it.
  const marks = useMemo(
    () =>
      picking
        ? openingMarks(index, lesson.side, shownLine, everyProgress, view)
        : rowMarks(lesson, progress, view),
    [picking, index, everyProgress, lesson, progress, view, shownLine],
  );

  // Like canMove: nothing previews while a lesson loads.
  const here = !pending && peek?.key === key ? peek : undefined;
  const playing = here?.kind === 'play' ? here : undefined;
  // A playback plays in its candidate's position, wherever the pointer goes.
  const pointer = playing ? playing.from : here?.candidate;
  // Stockfish's best move for the board's position, whatever engine judges
  // the bar, and the rows of its moves the list shows, both from the
  // analysis the move labels read, deepening while it runs. Only Explore
  // shows them, so Practice asks for nothing here.
  const analysis = useAnalysis('stockfish', mode === 'explore' ? shownLine : null);
  const lines = analysis?.lines;
  const engineRows = useMemo(
    () => (lines ? engineCandidates(lesson, key, lines) : []),
    [lesson, key, lines],
  );
  const final = analysis?.final;
  // The same rows until one of these changes, as the rows built from them are.
  const top = useMemo(
    () => listedEngineMoves(view, mode, picking, engineRows, final),
    [view, mode, picking, engineRows, final],
  );
  // Where the board is in the opened guide: its panel's rows, and its steps.
  const boardKeys = useMemo(() => view.keys.slice(0, view.ply + 1), [view]);
  const openedPlace = useMemo(() => opened && guidePlace(opened, boardKeys), [opened, boardKeys]);
  // The opened guide's steps come first: it is the trap the learner chose.
  const openedSteps = (listsOpportunities(mode) && openedPlace?.steps) || NO_STEPS;
  const others = listsOtherSteps(mode, picking) ? stepSources : undefined;
  const { cue } = view;
  const steps = useMemo(
    () => (others ? opportunitySteps(others, boardKeys, cue, openedSteps, opened) : openedSteps),
    [others, boardKeys, cue, openedSteps, opened],
  );
  const shownSteps = useChances(steps, others, shownLine);
  const added = useMemo(
    () => stepRows(key, steps, [...view.candidates, ...top]),
    [key, steps, view.candidates, top],
  );
  // Rows the lesson counts no games for (Stockfish's, the opportunities'):
  // with a lichess account, their shares at the board's position, asked live
  // where the list would show them (`CandidateList`: more than one row's).
  const live = useLichessShares(
    shownLine,
    key,
    explorerBand(opponent),
    sharesShown(view.candidates, [...top, ...added]),
  );
  const sharedTop = useMemo(() => withLiveShares(top, live), [top, live]);
  const sharedAdded = useMemo(() => withLiveShares(added, live), [added, live]);
  // The rows Stockfish judges: the guide's, those of moves that serve an
  // opportunity, and its own top moves that are a trap's mistake, whose
  // badge says what the mistake costs.
  const judgedRows = [...view.candidates, ...topMistakes(view, top, steps), ...added];
  // Stockfish's verdict on each guide candidate, from the same final analysis
  // and, for a move it doesn't list, the final analysis of where that leads.
  const state = useHeldState();
  const before = finalOnly(analysis);
  const lineAfter = (uci: Uci) => [...shownLine, uci];
  const afters = useFinalAnalyses(
    'stockfish',
    before ? judgedRows.map(({ move }) => lineAfter(move.uci)) : [],
  );
  const judged = judgedRows.flatMap(({ move }, n) => {
    const verdict = before && engineVerdict(before, afters[n], move.uci, current.turn, lesson.side);
    return verdict ? [[move.uci, verdict] as const] : [];
  });
  // The same map until a verdict changes, so the screen's guidance holds
  // through each depth of a search that changes none.
  const judgedText = JSON.stringify(judged);
  const verdicts = useMemo(
    () => new Map<Uci, EngineVerdict>(JSON.parse(judgedText) as typeof judged),
    [judgedText],
  );
  const previewOf = useCallback(
    (at: Pointer) => preview(lesson, view, at, [...top, ...added]),
    [lesson, view, top, added],
  );
  const previewed = useMemo(() => pointer && previewOf(pointer), [pointer, previewOf]);
  // A dragged piece, or else one a click selected.
  const lifted = pointer?.at === 'drag' ? pointer.from : here?.selected;
  const pointed = here?.note;
  const played = playing?.played;
  const best = lines?.[0].uci;
  const { refutation, quality } = game;
  // Memoized by hand, since the hooks below end the React Compiler's scopes:
  // the same guidance through every depth of a search that changes none of
  // this, so the screen built from it redraws nothing.
  const shown = useMemo(
    () =>
      guidance({
        view,
        mode,
        switches: settings,
        picking,
        preview: previewed,
        lifted,
        pointed,
        playing: played,
        engine: { best, top: sharedTop, final, verdicts },
        refutation,
        quality,
        steps: shownSteps,
        stepRows: sharedAdded,
      }),
    [
      view,
      mode,
      settings,
      picking,
      previewed,
      lifted,
      pointed,
      played,
      best,
      sharedTop,
      final,
      verdicts,
      refutation,
      quality,
      shownSteps,
      sharedAdded,
    ],
  );
  // The cue is felt as it lands: when the opponent plays the mistake, not
  // when the board steps back onto it or the screen opens there. A mistake
  // the learner plays for the other side already ticks as their move.
  const landed = opponentMoves && acts && !acts.replied && moves.length === acts.cue.ply;
  const playedBefore = useRef(moves.length);
  useEffect(() => {
    if (landed && playedBefore.current < moves.length) haptic('moveLanded');
    playedBefore.current = moves.length;
  }, [landed, moves.length]);
  // The board's own move's label comes first: it needs the position before
  // too. If that search gave up, the label never comes, so don't wait for it.
  const labelled =
    ply === 0 ||
    game.quality !== undefined ||
    analysisError(ctrl, 'stockfish', shownLine.slice(0, -1), state) !== undefined;
  const judging = verdictSearch(shown, rareShown, final && labelled, (uci) => {
    const line = lineAfter(uci);
    const [after] = storedAnalyses(ctrl, 'stockfish', [line], state);
    if (isFinal(after)) return 'final';
    if (analysisError(ctrl, 'stockfish', line, state)) return 'failed';
    return after ? 'started' : 'none';
  });
  useSearch('stockfish', judging ? lineAfter(judging) : null);
  const frames = useMemo(
    () =>
      shown.playing ? ideaPlayback(shown.playing.idea, parsePositionKey(shown.playing.at)!) : [],
    [shown.playing],
  );
  // An idea the guidance no longer shows (the mode or a switch changed) stops,
  // or its peek would hold the board with no controls to end it.
  if (playing && !shown.playing) dispatch({ type: 'stop' });
  const frame = playing && frames[playing.step];
  const stepping = playing?.auto && playing.step < frames.length - 1;
  useEffect(() => {
    if (!stepping) return;
    const timer = setTimeout(() => dispatch({ type: 'step' }), PLAYBACK_STEP_MS);
    return () => clearTimeout(timer);
  }, [dispatch, stepping, playing?.step, playing?.played]);

  // A piece dragged over a square previews its candidate there. Over a
  // square without one it is only the piece, so dragging on over such
  // squares re-renders nothing.
  const pointDrag = (drag: Drag<Square> | null) => {
    const at: Pointer | undefined = drag ? { at: 'drag', ...drag } : undefined;
    const candidate = at && !previewOf(at) ? { ...at, to: undefined } : at;
    dispatch({ type: 'candidate', key, candidate });
    // A drag that ends without a move lets the piece go. Chessground does too,
    // except after a drop on another square the piece can't move to, where it
    // keeps the piece selected and this lets it go (a known gap).
    if (!drag) dispatch({ type: 'select', key });
  };
  const playMove = (uci: string) => {
    if (canMove) game.play(uci);
  };
  const play = (candidate: Candidate) => playMove(candidate.move.uci);
  // By hand like `shown`, so the board redraws only when what it shows changes.
  const drawn = useMemo(
    () => lessonBoard({ side: lesson.side, key, guidance: shown, current, canMove, frame }),
    [lesson.side, key, shown, current, canMove, frame],
  );
  const board: Omit<BoardProps, 'dom'> = {
    ...drawn,
    // As the game records it, so a king dropped on its rook is the book castle.
    onMove: (from, to) => {
      const uci = dropMove(current.fen, from, to);
      if (uci) playMove(uci);
    },
    onDrag: pointDrag,
    onPress: (square, picked) => {
      if (frame) return;
      const press = boardPress(shown, current, canMove, square, picked);
      if (press && press !== 'end') {
        play(press);
        return;
      }
      if (press === 'end') dispatch({ type: 'candidate', key });
      // Any press selects a piece the way the board does, and draws its moves
      // as a drag would, or lets the piece go.
      dispatch({ type: 'select', key, selected: boardSelect(current, canMove, square, picked) });
    },
  };
  // The opponent's reply would move the board on and end a playback at once,
  // so none starts while one is on its way to the position shown, nor while
  // a lesson loads (like canMove).
  const playable = (note: NotePlace) =>
    game.replying || pending ? undefined : notePlayback(shown.playable, note.note)?.idea.type;
  const playback: Playback = {
    playing: shown.playing &&
      playing &&
      frame && {
        note: playing.played,
        idea: shown.playing.idea,
        step: playing.step,
        steps: frames.length,
      },
    playable,
    // From the preview on screen, which stays while the idea plays.
    play: (note) => {
      if (playable(note)) dispatch({ type: 'play', key, note: note.note });
    },
    goto: (step) => dispatch({ type: 'goto', step }),
    stop: () => dispatch({ type: 'stop' }),
  };

  return {
    game,
    opponent,
    /** The board's position is where the openings are picked. */
    picking,
    /** Where the board is in the opened guide (`guidePlace`). */
    place: openedPlace,
    view,
    guidance: shown,
    board,
    playback,
    /** Whether the learner may play the side to move's candidates now. */
    canPlay: canMove,
    play,
    /** A move played on the board now starts a Practice run: no move of the learner's comes before. */
    startsRun,
    /** The learner chooses Explore or Practice. */
    chooseMode: (mode: LessonMode) =>
      dispatch({ type: 'modeChosen', mode, line: moves, kinds, walk }),
    /** Each candidate row's progress mark, by its move (`rowMarks`). */
    marks,
    /** The lesson's saved progress marks. */
    progress,
    /** The note pointed at on the idea card. */
    pointedNote: shown.pointed,
    /** The candidate list shows its rare rows (`Guidance.rare`). */
    rareShown,
    /** The learner shows or hides the candidate list's rare rows. */
    showRare: (visible: boolean) =>
      dispatch({ type: 'rare', key, shown: visible, rows: shown.rare.map(({ move }) => move.uci) }),
    /**
     * The learner points at a candidate list row. Leaving a row keeps its
     * preview, so the learner can move on to its notes; `leave` ends it.
     */
    pointRow: (uci: Uci, time?: number) => {
      // Rows report every mouse move, and a dispatch renders the screen even
      // when the reducer keeps its state, so the mouse moving on a row already
      // pointed at sends none (its preview may be hidden by a playback or a
      // loading lesson). A press or focus always goes: it may hold the row.
      const candidate: Pointer = { at: 'row', uci };
      if (time !== undefined && peek?.key === key && samePointer(peek.candidate, candidate)) return;
      dispatch({ type: 'candidate', key, candidate, time });
    },
    /**
     * The learner points at an opportunity row, of the list or of an opened
     * guide: the board previews it, and `leave` ends it. Like `pointRow`, the
     * mouse moving on the row already pointed at sends nothing.
     */
    pointOpportunity: (preview: OpportunityPreview) => {
      const candidate: Pointer = { at: 'opportunity', preview };
      if (peek?.key === key && samePointer(peek.candidate, candidate)) return;
      dispatch({ type: 'candidate', key, candidate });
    },
    /** The mouse reaches the idea card at `time`: a row it only crossed on the way gives the card back. */
    reachCard: (time: number) => dispatch({ type: 'card', key, time }),
    /** The learner points at a note on the idea card, or at none. */
    pointNote: (note: BoardNote | undefined) => dispatch({ type: 'note', key, note }),
    /** The learner lets a note on the idea card go: the mouse leaves it, or a second tap. */
    leaveNote: (note: BoardNote) => dispatch({ type: 'leaveNote', key, note }),
    /** The learner leaves the candidates and the idea card, or the opportunities: previews end. */
    leave: () => dispatch({ type: 'leave' }),
  };
}

/**
 * `steps`, the moves' at the board after `line`, with the chance on each that
 * leads to an opportunity (`withChances`), from the opportunity list in
 * `sources`' band: at once where the list is already worked out (`keptOpportunities`),
 * else after the board shows, as the list is, since a big lesson's walk
 * takes a moment.
 */
function useChances(
  steps: ReadonlyMap<Uci, TrapStep>,
  sources: StepSources | undefined,
  line: readonly Uci[],
): ReadonlyMap<Uci, TrapStep> {
  const lesson = sources?.lesson;
  const band = sources?.band;
  const asked = useMemo(() => lesson && { lesson, band, line }, [lesson, band, line]);
  const shown = useDeferredValue(asked, undefined);
  const kept = asked && keptOpportunities(asked.lesson, asked.band, asked.line);
  // Walk only once the deferred value catches up with the board: until then it is another position's.
  const walked = useMemo(
    () =>
      shown && shown === asked && kept === undefined
        ? lessonOpportunities(shown.lesson, shown.band, shown.line)
        : undefined,
    [shown, asked, kept],
  );
  const reachAfter = (kept ?? walked)?.reachAfter;
  return useMemo(() => (reachAfter ? withChances(steps, reachAfter) : steps), [reachAfter, steps]);
}
