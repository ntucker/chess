/**
 * The lesson screen's wiring, one hook per job, each given what the ones
 * before it worked out: where the openings are picked, the learner's marks,
 * the opponent and the game, the Practice run, Stockfish's rows and verdicts,
 * what the learner points at, what of it all shows (`guidance`), an idea
 * playing back, and the board. Where the opponent plays its own moves
 * (`opponentPlays`) the learner moves their own side; elsewhere, either.
 */
import { useEffect, useMemo, useRef } from 'react';

import { haptic } from '@/components/haptics';
import { useNeedsStockfish } from '@/engine/demand';
import { type GameStore, useGame, useShownLine } from '@/game/useGame';
import { useOpponent } from '@/opponent/useOpponent';
import { usePlayedPerson } from '@/resources/profiles';
import { useSettings } from '@/settings/SettingsProvider';
import { SLICE_MS } from '@/slices';

import { type FacingGuides, facingRows } from './facing';
import { cueActs, guidance, listsReplies } from './guidance';
import {
  bookMoves,
  bookMovesAt,
  endedAt,
  type GameGuides,
  guideAlone,
  type GuideSource,
  isLesson,
} from './guides';
import { walkImpliedEnds } from './impliedEnds';
import type { Lesson, PositionKey, Uci } from './lesson';
import type { OpportunityGuide, StepSources } from './opportunityGuide';
import type { ScreenStore } from './screen';
import type { Candidate } from './select';
import { useAgainstPerson } from './useAgainstPerson';
import { useEngineRows } from './useEngineRows';
import { useLessonBoard } from './useLessonBoard';
import { useLessonOpponent } from './useLessonOpponent';
import { useLessonPreview } from './useLessonPreview';
import { useListSteps } from './useListSteps';
import { useOpeningPick } from './useOpeningPick';
import { usePlayback } from './usePlayback';
import { usePracticeRun } from './usePracticeRun';
import { useProgressMarks } from './useProgressMarks';
import { useRowVerdicts } from './useRowVerdicts';
import { useVerdictSearch } from './useVerdictSearch';
import { lessonView, withFacing } from './view';

/**
 * The lesson `explored` played on the board, the game held in `store` and
 * the screen's mode and previews in `screen`. The start position,
 * and the moves the openings share after it, are where the learner picks the
 * opening (src/lesson/openings.ts): nobody replies there, so the learner
 * plays each move whoever's turn it is.
 * While `pending`, the game has moved on to a lesson still loading and the
 * store holds the one shown, so the learner can't move or preview a move.
 * While `playedThrough`, the board holds all of a game played elsewhere: nobody
 * replies, so it stays that game, though the learner may play on.
 * With an opportunity's guide open (`opened`), `walk` is its walk
 * (`guideWalk`): a Practice run plays it in the lesson's place, and Explore
 * marks its positions seen. In Explore the candidate list tells what each move
 * does for the opened guide's trap and for the other opportunities (`steps`),
 * listing those moves nothing else lists.
 */
export function useLesson(
  explored: Lesson,
  store: GameStore,
  screen: ScreenStore,
  {
    pending,
    reducedMotion = false,
    playedThrough = false,
    walk,
    opened,
    stepSources,
    guides,
    facing,
  }: {
    readonly pending: boolean;
    /** The device asks for less motion (`useLessonPreview`). */
    readonly reducedMotion?: boolean;
    readonly playedThrough?: boolean;
    readonly walk?: Lesson;
    /** The opened opportunity's guide. */
    readonly opened?: OpportunityGuide;
    /** Where the other opportunities' steps come from. */
    readonly stepSources?: readonly StepSources[];
    /**
     * The guides the game goes through, `explored` the one shown here
     * (`shownLesson`). Without them the game is all in `explored`'s.
     */
    readonly guides?: GameGuides;
    /** What is loaded of the other side's guides, where the page shows it (`showsFacing`). */
    readonly facing?: FacingGuides;
  },
) {
  const [{ mode: run, peek, rareKey }, dispatch] = screen;
  const { mode } = run;
  const playedWalk = mode === 'practice' ? walk : undefined;
  const lesson = playedWalk ?? explored;
  const walking = !!playedWalk;
  const settings = useSettings();
  const opponent = useOpponent();
  // Moves are labelled by Stockfish whatever judges the bar: Maia's judgement
  // could call a book move a mistake. So Stockfish runs while this is in front.
  useNeedsStockfish();
  const [{ moves, ply: shownPly }] = store;
  const line = useShownLine(store);
  // A walk's lines are its own, whichever guides the game goes through.
  const through = walking ? undefined : guides;
  const played = useMemo(() => through ?? guideAlone(lesson, moves), [through, lesson, moves]);
  // The guide alone says whether the board is at a cue, which decides who replies there.
  const guideView = useMemo(
    () => lessonView({ lesson, through: played, line: moves, ply: shownPly, opponent }),
    [played, lesson, moves, shownPly, opponent],
  );
  const { key } = guideView;
  useImpliedEnds(lesson, guideView.guides);
  const { picking, picks } = useOpeningPick({
    lesson,
    walk,
    walking,
    opened,
    view: guideView,
    moves,
  });
  const acts = useMemo(() => cueActs(guideView, mode, picking), [guideView, mode, picking]);
  // The person who plays, and whose own replies are listed. An opened guide that is practised
  // plays its own moves instead, and so does a cue for as long as its payoff takes.
  const profile = usePlayedPerson(walking ? undefined : settings.profile);
  const replier = acts?.payoff === 'playing' ? undefined : profile;
  const againstView = useAgainstPerson(guideView, line, {
    opponent,
    profile: replier,
    listed: listsReplies({ mode, picking, switches: settings }),
  });
  const view = useMemo(() => withFacing(againstView, facing), [againstView, facing]);
  const ended = useMemo(() => endedAt(played, moves, shownPly), [played, moves, shownPly]);
  const { lineEnd } = view;
  const lineCompleted =
    lineEnd !== undefined && endedAt(played, moves, lineEnd).includes(lesson.id);
  const { progress, marks } = useProgressMarks({
    lesson,
    walk,
    view: againstView,
    picking,
    mode: run,
    ended,
  });
  const rival = useLessonOpponent({
    guides: played,
    walk: playedWalk,
    game: store[0],
    mode: run,
    picking,
    marks: progress,
    acts,
    replier,
    replies: !playedThrough,
  });
  const book = useMemo(() => bookMoves(played, moves), [played, moves]);
  const bookHere = useMemo(() => bookMovesAt(played, shownPly), [played, shownPly]);
  const game = useGame(store, rival, { side: lesson.side, judge: 'stockfish', book });
  const { ply, plies, current, quality, refutation } = game;
  // The store drops a move made while a lesson loads, so the board offers
  // none: chessground would show the dropped move until the lesson arrived.
  const canMove = game.canMove && !pending;
  // A mistake the learner plays for the other side already ticks as their move.
  useCueTick(!!rival && !!acts && !acts.replied && moves.length === acts.cue.ply, moves.length);
  const practice = usePracticeRun(screen, {
    side: lesson.side,
    walkId: walk?.walk?.id,
    moves,
    plies,
    ply,
    book,
    picks,
  });
  // A row that leaves the list (played, or stepped away from) never reports
  // a hover-out or blur, so a peek ends when the board moves on; otherwise
  // stepping back would preview that row again. Shown rare rows end too, so
  // each position's list starts with them hidden.
  const stale = (at?: PositionKey) => at !== undefined && at !== key;
  if (stale(peek?.key) || stale(rareKey)) dispatch({ type: 'board', key });
  const rareShown = rareKey === key;

  const { analysis, top } = useEngineRows({ view: againstView, line, mode, picking });
  // `place`: where the board is in the opened guide, for its panel's rows.
  const { place, steps, stepRows } = useListSteps({
    view: againstView,
    line,
    mode,
    picking,
    sources: stepSources,
    opened,
    top,
  });
  const facingShown = useMemo(
    () => facingRows(view, [...view.candidates, ...top, ...stepRows]),
    [view, top, stepRows],
  );
  // The rows beside the guide's: Stockfish's top moves, those of moves that serve an opportunity,
  // and the other side's guides'.
  const added = useMemo(() => [...top, ...stepRows, ...facingShown], [top, stepRows, facingShown]);
  // Stockfish judges every row, as the board's search deepens.
  const { verdicts, searches } = useRowVerdicts({
    line,
    rows: [...view.candidates, ...added],
    analysis,
    mover: current.turn,
    side: lesson.side,
  });

  const pointed = useLessonPreview(screen, { view, added, pending, reducedMotion });
  const { previewed, lifted, note, playing } = pointed;
  const playedNote = playing?.played;
  const best = analysis?.lines[0].uci;
  const final = analysis?.final;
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
        pointed: note,
        playing: playedNote,
        engine: { best, top, final, verdicts },
        refutation,
        quality,
        steps,
        stepRows,
        facingRows: facingShown,
      }),
    [
      view,
      mode,
      settings,
      picking,
      previewed,
      lifted,
      note,
      playedNote,
      best,
      top,
      final,
      verdicts,
      refutation,
      quality,
      steps,
      stepRows,
      facingShown,
    ],
  );
  useVerdictSearch({ shown, line, searches, rareShown, final, quality });

  // The opponent's reply would move the board on and end a playback at once,
  // so none starts while one is on its way to the position shown, nor while
  // a lesson loads (like canMove).
  const leaving = game.replying || pending;
  const { frame, playback } = usePlayback(playing, dispatch, { key, shown, leaving });
  const playMove = (uci: Uci) => {
    if (canMove) game.play(uci);
  };
  const board = useLessonBoard({
    side: lesson.side,
    key,
    current,
    shown,
    frame,
    canMove,
    play: playMove,
    pointing: pointed.boardPointing,
  });

  return {
    game,
    opponent,
    /** The person the opponent plays as, if one does. */
    profile,
    /** The same, while the replies are their own moves rather than the guide's. */
    replier,
    /** The board's position is where the openings are picked. */
    picking,
    /** Where the board is in the opened guide (`guidePlace`). */
    place,
    view,
    guidance: shown,
    /** The moves the guides recommend at the board's position (`bookMovesAt`). */
    bookHere,
    /** The last move to an end of the lesson's line (`LessonView.lineEnd`) is its guide's own, so a clean run passes it. */
    lineCompleted,
    board,
    playback,
    /** Whether the learner may play the side to move's candidates now. */
    canPlay: canMove,
    play: (candidate: Candidate) => playMove(candidate.move.uci),
    ...practice,
    marks,
    progress,
    /** The note pointed at on the idea card. */
    pointedNote: shown.pointed,
    pointedSetup: pointed.pointedSetup,
    routeWalk: pointed.walk,
    /** The candidate list shows its rare rows (`Guidance.rare`). */
    rareShown,
    /** The learner shows or hides the candidate list's rare rows. */
    showRare: (visible: boolean) =>
      dispatch({ type: 'rare', key, shown: visible, rows: shown.rare.map(({ move }) => move.uci) }),
    ...pointed.pointing,
  };
}

/**
 * Works out where the lines of `lesson` and of the `guides` loaded beside it end (`impliedEnds`) a
 * slice at a time between frames, so the board finds it done when it gets there.
 */
function useImpliedEnds(lesson: Lesson, guides: readonly GuideSource[]) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slice = () => {
      const until = performance.now() + SLICE_MS;
      const left = [lesson, ...guides.filter(isLesson)].some((guide) =>
        walkImpliedEnds(guide, () => performance.now() < until),
      );
      if (left) timer = setTimeout(slice);
    };
    timer = setTimeout(slice);
    return () => clearTimeout(timer);
  }, [lesson, guides]);
}

/**
 * The cue is felt as it lands (`landed`, with `count` moves played): when the
 * opponent plays the mistake, not when the board steps back onto it or the
 * screen opens there.
 */
function useCueTick(landed: boolean, count: number) {
  const before = useRef(count);
  useEffect(() => {
    if (landed && before.current < count) haptic('moveLanded');
    before.current = count;
  }, [landed, count]);
}
