import { useController, useDLE } from '@data-client/react';
import { type ComponentProps, use, useDeferredValue, useMemo, useReducer, useState } from 'react';

import type { HeadlineProps } from '@/components/GameStatus';
import type { Header } from '@/components/Header';
import { usePushUnlessNavigating } from '@/components/navigation';
import type { ScoresheetReview } from '@/components/ReviewLinks';
import type { ShareLink } from '@/components/ShareLink';
import type { Scoresheet } from '@/components/Scoresheet';
import type { ScoresheetOpener } from '@/components/ScoresheetPage';
import { sideNames } from '@/components/review/reviewView';
import type { BoardColumn } from '@/components/Stage';
import { gameLink, type GameLinkTarget } from '@/game/origin';
import { type Color, colorName, opposite, sanAt } from '@/game/replay';
import { type GameStore, useShownLine } from '@/game/useGame';
import {
  listsOpportunities,
  listsTopMoves,
  opportunitiesShown,
  shownRows,
} from '@/lesson/guidance';
import { countedBranches } from '@/lesson/guideWalk';
import { type Lesson, type PositionKey, type Uci, type VariationId } from '@/lesson/lesson';
import { guideMarks } from '@/lesson/marks';
import {
  lessonsAfter,
  lessonsFrom,
  openingsLesson,
  pickingMoves,
  sameLine,
  startsWith,
  withOpenings,
} from '@/lesson/openings';
import {
  cueGuide,
  rowLine,
  type OpportunityGuide,
  type StepSources,
} from '@/lesson/opportunityGuide';
import {
  asksShares,
  bandPlayers,
  type Candidate,
  candidates,
  captionName,
  explorerBand,
  opponentBand,
  pathNames,
  rowVariation,
  shareSource,
} from '@/lesson/select';
import { initialScreen, screenReducer } from '@/lesson/screen';
import { useLesson } from '@/lesson/useLesson';
import {
  previewedCandidate,
  previewedGuideRow,
  previewedSetup,
  type NotePlace,
} from '@/lesson/view';
import { rowFamily } from '@/opportunity/families';
import { useLichessShares } from '@/lichess/useLichessShares';
import { MAIA_RATINGS } from '@/maia/ratings';
import type { Cue } from '@/opportunity/cue';
import {
  estimatedSetup,
  type SavedSetup,
  savedGuide,
  savedKey,
  sourceShares,
  withSavedSetups,
} from '@/opportunity/saved';
import { useSetupFinder } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import { describeOpponent, isMaia, type Opponent } from '@/opponent/opponent';
import type { Mark } from '@/progress/progress';
import { getAccounts } from '@/resources/accounts';
import { getLesson, LessonIndexContext, type LessonId } from '@/resources/lesson';
import { getSavedSetups, saveSetup, unsaveSetup } from '@/resources/savedSetups';
import { opportunityHref, type PlayedGame, positionHref, reviewHref } from '@/review/address';
import { useSettings } from '@/settings/SettingsProvider';

import type { CandidateList } from './CandidateList';
import type { CueModel, OpportunityCard } from './CueCards';
import { type IdeaAside, type IdeaCard, noNotesText } from './IdeaCard';
import type { LessonControls } from './LessonControls';
import type { FinderProps, SavedProps } from './OpportunityList';
import type { OpportunityPanel } from './OpportunityPanel';
import type { TrapCard } from './TrapCard';
import { useCloseOpportunity } from './useOpeningsAddress';
import { useOpenedSetup } from './useOpenedSetup';
import { describeStatus, OPENINGS_TITLE, type Status, shownEnding } from './status';

/** What the lesson screen is given: the address's lesson and the game held above it. */
export interface LessonScreenInput {
  /** The lesson the address names, none at the start. */
  readonly id?: LessonId;
  /** That lesson, loaded; none before one is picked. */
  readonly picked: Lesson | undefined;
  /** The side the learner plays, the lesson's once one is picked. */
  readonly side: Color;
  /** The learner chooses to play as the other side, from its start. */
  readonly onPlayAs: (side: Color) => void;
  readonly store: GameStore;
  /** The game has moved on to a lesson still loading: the learner can't move. */
  readonly pending: boolean;
  /** The move that picked the lesson loading. */
  readonly pendingMove?: Uci;
  /** A lesson, or the next page, has been loading long enough to say so. */
  readonly loading: boolean;
  /** The game this one was imported from, while the moves on the board are still its moves. */
  readonly played?: PlayedGame;
  /** The opportunity the address opened from the list (`opportunityHref`), its set-up's key. */
  readonly opportunity?: PositionKey;
}

type HeaderProps = ComponentProps<typeof Header>;
type BoardColumnProps = ComponentProps<typeof BoardColumn>;

/**
 * What the lesson screen shows, worked out once and handed to whichever
 * layout draws it: plain data, and the props of the blocks every layout
 * shares. A layout decides where each block goes, never what it says.
 */
export interface LessonScreenModel {
  /** The tab's title. */
  readonly title: string;
  readonly header: Pick<HeaderProps, 'place' | 'placeLink' | 'onRestart'>;
  readonly board: Pick<BoardColumnProps, 'game' | 'board' | 'onSwap' | 'player'> & {
    readonly rival: Pick<BoardColumnProps['rival'], 'name' | 'detail' | 'detailWideOnly'>;
  };
  /** The move on the board, for the stepper's middle; `started` once the game has a move. */
  readonly stepper: Pick<ComponentProps<typeof ScoresheetOpener>, 'san' | 'ply'> & {
    readonly started: boolean;
  };
  readonly headline: Pick<
    HeadlineProps,
    'eyebrow' | 'title' | 'titleTip' | 'detail' | 'failure' | 'eyebrowLink'
  >;
  /**
   * What the status says beyond the headline: how much of it a phone draws,
   * and why Stockfish's moves stand in for the guide's. The phone's layout
   * reads them with `headlineNews`, which also needs what it shows around
   * the headline.
   */
  readonly status: Pick<Status, 'news' | 'pastGuide'>;
  /**
   * The game's review: the scoresheet's button, which opens it at any point
   * after the first move, and whether the headline offers it: once the game
   * ends.
   */
  readonly review: {
    readonly button: ComponentProps<typeof ScoresheetReview>;
    readonly offered: boolean;
  };
  /** The scoresheet's Share button: a link to the position shown, once the game has started. */
  readonly share: ComponentProps<typeof ShareLink>;
  /** An imported game's own page on lichess or chess.com, for a button by the scoresheet. */
  readonly link?: GameLinkTarget;
  /**
   * Past the guide, where Stockfish's moves stand in for the guide's and no
   * idea card shows, why: the headline's title and detail again, for a
   * narrow page to show in the idea pane's place.
   */
  readonly aside: ComponentProps<typeof IdeaAside> | null;
  /** The moves the learner can point at: the guide's, else past it Stockfish's. */
  readonly moves: Omit<ComponentProps<typeof CandidateList>, 'density'> | null;
  /** The notes of the position, or of the candidate pointed at. */
  readonly idea: Omit<ComponentProps<typeof IdeaCard>, 'density'> | null;
  readonly trap: ComponentProps<typeof TrapCard> | null;
  /**
   * The cue the board is in (Explore only), which takes the trap card's
   * place for the other side's mistake, where there is a guide to open or a note.
   */
  readonly cue: CueModel | null;
  /** In Practice, whether the learner's move at a cue punished the mistake. */
  readonly opportunity: ComponentProps<typeof OpportunityCard> | null;
  /**
   * The list of the lesson's opportunities and the finder's (in Explore, on
   * any lesson), as its inputs: the list works the lesson's rows out itself,
   * once it shows, since a big lesson's walk takes a moment.
   * Not `opportunity`, the Practice card after the learner's move at a cue.
   */
  readonly opportunities: Omit<ComponentProps<typeof OpportunityPanel>, 'density'> | null;
  /** The game's moves. */
  readonly scoresheet: Omit<ComponentProps<typeof Scoresheet>, 'fill'>;
  readonly settings: Pick<ComponentProps<typeof LessonControls>, 'mode' | 'onMode'>;
  /** The side the learner plays (the lesson's once one is picked). */
  readonly learner: Color;
  readonly sources: Lesson['sources'];
  /** The learner leaves the moves and the idea: the preview ends. */
  readonly onLeave: () => void;
}

/**
 * The lesson `picked`, played on the board in Explore or Practice, or before
 * one is picked the openings of `side` alone: everything the screen shows.
 */
export function useLessonScreen({
  id,
  picked,
  side,
  onPlayAs,
  store,
  pending,
  pendingMove,
  loading,
  played,
  opportunity: opened,
}: LessonScreenInput): LessonScreenModel {
  const ctrl = useController();
  const push = usePushUnlessNavigating();
  const closeOpportunity = useCloseOpportunity();
  const index = use(LessonIndexContext);
  // Until the device answers, none: the lesson plays its own marks alone.
  const everySaved = useDLE(getSavedSetups).data?.lessons;
  const saved = (id && everySaved?.[id]) || NO_SETUPS;
  // The mistakes the learner's saved set-ups measured play as the lesson's own marks.
  const withSaved = useMemo(() => picked && withSavedSetups(picked, saved), [picked, saved]);
  // Before one is picked, the openings of `side` alone.
  const lesson = useMemo(
    () => (withSaved ? withOpenings(withSaved, index) : openingsLesson(index, side)),
    [withSaved, index, side],
  );
  const { auto, opponent } = useSettings();
  // The opponent's band in the file's own counts, which `withOpenings` drops where the openings are picked.
  const band = picked && opponentBand(picked, opponent);
  const screen = useReducer(screenReducer, initialScreen);
  // Explore, or Practice with whether the run is clean.
  const [{ mode: modeState }] = screen;
  const { mode } = modeState;
  const listing = !!picked && listsOpportunities(mode);
  const shownLine = useShownLine(store);
  const finder = useLessonFinder(id, picked, opponent, shownLine, listing);
  const savedSetups: SavedProps = {
    setups: saved,
    onUnsave: (key) => {
      if (id) void ctrl.fetch(unsaveSetup, { lesson: id, key });
    },
  };
  // The set-up the address opened, as its guide: the lesson's, a saved one's or the finder's.
  // Its measure goes on in Practice, whose run plays its walk once measured.
  const openedSetup = useOpenedSetup({
    id,
    picked,
    opened,
    band,
    board: shownLine,
    saved: savedSetups,
    finder,
  });
  const walk = openedSetup?.walk;
  // After the screen shows, its first render too (so null: React doesn't defer
  // to an undefined start), since a big lesson's routes (`opportunityRoutes`)
  // take a moment the first time.
  const deferredSources = useDeferredValue(useStepSources(picked, band, saved, finder.found), null);
  // Never the last lesson's while the new one's are worked out.
  const stepSources =
    deferredSources && deferredSources.lesson === picked ? deferredSources : undefined;
  const {
    game,
    picking,
    place,
    view,
    guidance,
    board,
    playback,
    canPlay,
    play,
    pointedNote,
    marks,
    progress,
    rareShown,
    showRare,
    pointRow,
    pointOpportunity,
    reachCard,
    pointNote,
    leaveNote,
    leave,
    startsRun,
    chooseMode,
  } = useLesson(lesson, store, screen, {
    pending,
    // `played` holds only while the board has all of an imported game: nobody plays on from its end.
    playedThrough: !!played,
    walk,
    opened: openedSetup?.guide,
    stepSources,
  });
  const { acts, opportunity } = guidance;
  // The screen's last hook: what follows is worked out from these, and the
  // React Compiler memoizes none of what a hook call splits.
  const cueFacts = useCueFacts(lesson, acts?.cue ?? opportunity, opponentBand(lesson, opponent));
  // Not `game`, which changes every move, so the header's restart changes only with `runsGuide`.
  const { newGame } = game;
  const learner = lesson.side;
  const rival = opposite(learner);
  const described = describeOpponent(opponent);
  const shown = opportunitiesShown(mode, !!walk);
  // A Practice run inside an open guide starts once its opening is picked (`pickingMoves`):
  // nobody replies before that, and the start position picks no lesson, so the guide would close.
  const guideLine = walk && openedSetup?.guide.line;
  const runsGuide =
    mode === 'practice' && guideLine
      ? guideLine.slice(0, pickingMoves(index, learner, guideLine))
      : undefined;
  const preview = previewedCandidate(guidance.preview);
  const trap = guidance.trapIn === 'card' ? guidance.trap : undefined;
  const pastNote = (shown: NotePlace) => ({ lesson, shown, learner, playback });
  // The guide's note on the cue's mistake, once its punishment lands.
  const mistakeNote =
    guidance.trapIn === 'cue' && guidance.trap ? pastNote(guidance.trap.note) : undefined;
  const cueStatus = acts && cueFacts && { replied: acts.replied, payoff: acts.payoff, ...cueFacts };
  // A guide opens with the whole game where it is.
  const openGuide = (key: PositionKey) => {
    if (id) push(opportunityHref(id, game.moves, key, game.ply, played));
  };
  // The guide the cue's card opens, where the list shows.
  const guideOfCue =
    acts && id && listing && picked
      ? cueGuide(picked, acts.cue.before, band, openedSetup?.guide)
      : undefined;
  // The card is for notes, or for the notes of a candidate pointed at.
  // Stockfish's moves have none of their own.
  const ideaCard = guidance.notes.length > 0 || guidance.candidates.length > 0;
  const names = pathNames(view.variation);
  const { result } = game.latest;
  const started = game.moves.length > 0;
  const ending = shownEnding(
    { result, atLatest: game.atLatest, playing: !!playback.playing },
    learner,
  );
  // What the list of the rival's moves holds.
  const rivalMoves = !picking ? 'likely replies' : view.ply ? 'next move' : 'first move';
  /** Where the openings are picked, the lessons a move leads to. */
  const openings = (uci: Uci) => (picking ? lessonsAfter(index, learner, [...shownLine, uci]) : []);
  const line = view.variation.at(-1);
  // While picking, the header names no line, so a caption keeps its groups.
  const shortName = (variation: VariationId) =>
    captionName(lesson.variations[variation].name, picking ? [] : view.variation);
  const variationOf = (candidate: Candidate) => rowVariation(lesson, line?.id, candidate);
  const leadsTo = (candidate: Candidate) => {
    const into = openings(candidate.move.uci);
    if (into.length) return into.map((lessonId) => index[lessonId].title).join(' or ');
    const variation = variationOf(candidate);
    if (variation === undefined) return 'Leaves the guide';
    return variation === line?.id ? undefined : shortName(variation);
  };
  // What the guide's candidate rows and Stockfish's top moves' rows share.
  const rowProps = {
    position: view.key,
    pointed: preview?.move.uci,
    marks,
    playable: canPlay,
    onPlay: play,
    onTabOut: leave,
    steps: guidance.steps,
    stepRows: guidance.stepRows,
    // Past the guide too, the opportunities' rows are judged like the guide's.
    verdicts: guidance.verdicts,
    // An opened guide's replies show their shares in either list.
    shareTip: shareSource(lesson, opponent),
    replyShareTip: openedSetup?.source && sourceShares(openedSetup.source),
  };
  // Past the guide, a move of Stockfish's can lead back into it.
  const rejoins = (candidate: Candidate) => {
    const variation = variationOf(candidate);
    return variation === undefined ? undefined : `Rejoins ${shortName(variation)}`;
  };
  // Pointing at an opening, or picking up a piece that plays one, starts
  // loading its lesson, so playing it needn't wait. A failure shows once the
  // opening is picked.
  const load = (lessonId: LessonId) => {
    ctrl.fetchIfStale(getLesson, lessonId);
  };
  const pointCandidate = (uci: Uci, time?: number) => {
    openings(uci).forEach(load);
    pointRow(uci, time);
  };
  const onDrag: typeof board.onDrag = (drag) => {
    // Each report repeats the request, which fetchIfStale makes free.
    if (picking && drag) lessonsFrom(index, learner, shownLine, drag.from).forEach(load);
    board.onDrag?.(drag);
  };

  // The opening's name opens the list of every opening, which marks where the board is.
  // From the line's id, which the React Compiler sees unchanged from move to move.
  const lineId = line?.id;
  const listLink = {
    href: {
      pathname: '/openings',
      params: id === undefined ? {} : { lesson: id, ...(lineId && { variation: lineId }) },
    },
    label: 'Every opening',
  } as const;

  // A list that isn't Stockfish's is the side to move's: the learner's or the rival's.
  const sideHeading = view.learnerToMove
    ? { heading: 'Your candidates', owner: undefined }
    : { heading: rivalMoves, owner: colorName(rival) };
  // The guide's moves, with any of Stockfish's after them, or past the
  // guide's moves Stockfish's alone. Either ends with the opportunities'
  // moves nothing else lists, which past the guide can be all it shows.
  const list = guidance.candidates.length
    ? {
        ...rowProps,
        ...sideHeading,
        // At the start each move's opening is the point; later the idea card names it.
        leadsAlways: picking,
        leadsTo,
        candidates: guidance.candidates,
        // Inside the guide, Stockfish's rows are at most its best (`listedEngineMoves`).
        engineBest: guidance.top.at(0),
        opportunities: guidance.opportunities,
        rare: guidance.rare,
        rareShown,
        onShowRare: showRare,
        main: guidance.main,
        onPoint: pointCandidate,
      }
    : guidance.top.length || guidance.stepRows.length
      ? {
          ...rowProps,
          // Before Stockfish lists any, the opportunities' moves are the side's own.
          ...(guidance.top.length ? { heading: 'top moves', owner: 'Stockfish' } : sideHeading),
          // No idea card names where the row pointed at leads.
          leadsAlways: true,
          leadsTo: rejoins,
          candidates: guidance.top,
          rare: [],
          rareShown: false,
          onShowRare: showRare,
          main: guidance.top[0],
          onPoint: pointRow,
        }
      : null;
  // A pick's wait shows on its row, so the headline and the list stay put; a
  // wait with no row shown for it (Back or Forward, a hidden rare move) is the headline's.
  const loadingMove =
    loading && list && shownRows(list).some(({ move }) => move.uci === pendingMove)
      ? pendingMove
      : undefined;
  // With a lichess account, the shares of rows the lesson counts no games for
  // (Stockfish's, the opportunities', a lone guide move's), asked at the board's
  // position where the list would show them.
  const live = useLichessShares(
    shownLine,
    view.key,
    explorerBand(opponent),
    !!list && asksShares(shownRows(list)),
  );
  const moves: LessonScreenModel['moves'] = list && { ...list, loadingMove, live };

  const { pastGuide, news, ...headline } = describeStatus(view, {
    picking,
    loading: loading && loadingMove === undefined,
    title: lesson.title,
    names,
    rival: colorName(rival),
    engine: described.name,
    replying: game.replying,
    viewing: !game.atLatest,
    auto,
    canPlay,
    lineEnded: guidance.lineEnded,
    startsRun,
    practice:
      modeState.mode === 'practice' ? { clean: modeState.clean, verdict: game.quality } : undefined,
    ending,
    cue: cueStatus,
  });
  // Where Stockfish's moves stand in for the guide's, a narrow page tells why
  // in the idea pane's place. A failure keeps the headline's.
  const aside =
    pastGuide && listsTopMoves(view, mode) && !ideaCard && !game.error
      ? { title: pastGuide, detail: headline.detail }
      : null;

  return {
    title: `${lesson.title} · Opening Night`,
    header: {
      // Only the latest line's name and its parent's, since the path won't fit a narrow page.
      place: picking
        ? { name: OPENINGS_TITLE }
        : { name: names.at(-1) ?? lesson.title, parent: names.at(-2) },
      placeLink: listLink,
      // Back to the start position, from the side the learner plays, in the same mode;
      // in Practice inside a guide, to its opening picked, so a clean run starts there.
      onRestart: () => newGame(runsGuide),
    },
    board: {
      game,
      rival: {
        // An imported game's moves are its players', not the guide's: the bar names them as its review does.
        ...(played
          ? { name: sideNames(learner, played.players)[rival], detail: colorName(rival) }
          : {
              name: colorName(rival),
              detail: `The guide's moves, then ${described.lead.toLowerCase()}`,
            }),
        // A phone's bar has room for the strength alone: its control says how it plays.
        detailWideOnly: true,
      },
      board: { ...board, onDrag },
      player: played?.players?.[learner] ? { name: played.players[learner] } : undefined,
      // The side is the lesson's once one is picked.
      onSwap: picking ? () => onPlayAs(rival) : undefined,
    },
    stepper: { san: game.plies[game.ply].move?.san, ply: game.ply, started },
    headline: {
      ...headline,
      failure: game.error && { who: described.name, error: game.error, onRetry: game.retry },
      eyebrowLink: listLink,
    },
    status: { news, pastGuide },
    review: {
      button: {
        href: reviewHref(game.moves, learner, id, played),
        started,
        // An imported game's review ends it as its result says, not by a resignation.
        resigns: played?.result ? undefined : game.toMove,
      },
      offered: !!ending,
    },
    share: { href: started ? positionHref(game.moves, game.ply, learner, id, played) : undefined },
    link: gameLink(played?.from),
    aside,
    moves,
    idea: ideaCard
      ? {
          lesson,
          title: preview ? `If ${preview.san}` : 'The idea',
          leadsTo: preview && leadsTo(preview),
          empty: preview && noNotesText(preview.san, guidance.verdicts?.get(preview.move.uci)),
          notes: guidance.notes,
          learner,
          playback,
          pointable: guidance.pointable,
          pointed: pointedNote,
          onPoint: pointNote,
          onLeave: leaveNote,
          onReach: reachCard,
        }
      : null,
    cue:
      acts && (guideOfCue || mistakeNote)
        ? {
            guide: guideOfCue && { guide: guideOfCue, onOpen: () => openGuide(guideOfCue.key) },
            note: mistakeNote,
          }
        : null,
    opportunity:
      opportunity?.tried && cueFacts
        ? {
            found: opportunity.found,
            mistake: cueFacts.mistake,
            reply: cueFacts.reply,
            tried: sanAt(opportunity.key, opportunity.tried),
            payoff:
              guidance.missedPayoff && sanAt(guidance.missedPayoff.key, guidance.missedPayoff.uci),
            notes: [...guidance.mistakeNotes.map(pastNote), ...(mistakeNote ? [mistakeNote] : [])],
          }
        : null,
    // In Practice, only an open guide shows: its branches and their marks.
    opportunities:
      id && picked && shown
        ? {
            // The file's own counts, which `withOpenings` drops where the openings are picked.
            lesson: picked,
            band,
            line: shownLine,
            progress,
            players: bandPlayers(picked, opponent),
            // A history entry of its own, so Back returns to the game as left
            // (`useOpeningsGame`). A row's line replaces the game, an imported
            // one's players with it; a guide opens with the whole game where it is.
            onOpen: (line, key) => push(opportunityHref(id, line, key)),
            onGuide: openGuide,
            opened: openedSetup &&
              place && {
                ...openedSetup,
                place,
                marks: walk ? guideMarks(walk, progress, openedSetup.guide) : NO_MARKS,
                practice:
                  shown === 'branches' && walk
                    ? countedBranches(walk, openedSetup.guide)
                    : undefined,
                // Practice tests the trap, so its family chips, which give the answer away, wait for Explore.
                familyOf:
                  shown === 'all'
                    ? (reply) => rowFamily(picked, band, openedSetup.guide, reply)
                    : undefined,
                onJump: (path) => jumpTo(store, openedSetup.guide, path),
                previewed: previewedGuideRow(guidance.preview),
                onPreview: pointOpportunity,
                onPreviewEnd: leave,
                onBack: closeOpportunity,
              },
            previewed: previewedSetup(guidance.preview),
            onPreview: pointOpportunity,
            onPreviewEnd: leave,
            saved: savedSetups,
            finder,
          }
        : null,
    trap: trap
      ? {
          lesson,
          trap,
          mistake: game.plies[trap.ply + 1].move!.san,
          fell: game.plies[trap.ply].turn,
          learner,
          playback,
          onBack: () => game.goto(trap.ply),
        }
      : null,
    scoresheet: {
      plies: game.plies,
      marks: game.qualities,
      ply: game.ply,
      // A record of the line, so it outlives the trap's card.
      trapped: view.trap && view.trap.ply + 1,
      onGoto: game.goto,
    },
    settings: { mode, onMode: chooseMode },
    learner,
    sources: lesson.sources,
    onLeave: leave,
  };
}

/**
 * Where the candidate list's steps come from besides an opened guide
 * (`opportunitySteps`), once a lesson is picked: the lesson as shipped, in
 * the opponent's band, and the guides of the learner's saved set-ups, then
 * of the set-up estimate's not saved, as the opportunity list lists each
 * set-up once. Worked out again only when one of them changes.
 */
function useStepSources(
  picked: Lesson | undefined,
  band: number | undefined,
  saved: readonly SavedSetup[],
  found: readonly SavedSetup[],
): StepSources | undefined {
  return useMemo(() => {
    if (!picked) return undefined;
    const savedKeys = new Set(saved.map(savedKey));
    const unsaved = found.filter((setup) => !savedKeys.has(savedKey(setup)));
    return { lesson: picked, band, guides: [...saved, ...unsaved].map(savedGuide) };
  }, [picked, band, saved, found]);
}

/** No saved set-ups, the same each render. */
const NO_SETUPS: readonly SavedSetup[] = [];
/** An opened guide's marks where the lesson doesn't guide it: none. */
const NO_MARKS: ReadonlyMap<string, Mark> = new Map();

/**
 * Takes the game in `store` to a row of an opened opportunity's `guide`,
 * `path` from its set-up (`rowLine`). A line the game's moves already hold
 * is stepped to, as the scoresheet does, keeping the moves after it; any
 * other starts the game having played it.
 */
function jumpTo([game, dispatch]: GameStore, guide: OpportunityGuide, path: readonly Uci[]) {
  const line = rowLine(guide, game.moves, path);
  dispatch(
    startsWith(game.moves, line)
      ? { type: 'goto', ply: line.length }
      : { type: 'newGame', moves: line },
  );
}

/**
 * The set-up estimate (`useSetupFinder`) on the lesson `picked`, for its list: run from the
 * position the board showed when the learner last asked, while `listing`.
 * The replies it reads are lichess's games in the opponent's band when the
 * learner signed in with lichess, else Maia's at the
 * opponent's rating; against an engine, the band at its estimate, or Maia's top network. Another
 * lesson starts with none.
 */
function useLessonFinder(
  id: LessonId | undefined,
  picked: Lesson | undefined,
  opponent: Opponent,
  shownLine: readonly Uci[],
  listing: boolean,
): FinderProps {
  const ctrl = useController();
  const [from, setFrom] = useState<{ readonly lesson: Lesson; readonly line: readonly Uci[] }>();
  const line = picked && from?.lesson === picked ? from.line : undefined;
  // Until the device answers, Maia's: a run starts only once the learner asks.
  const signedIn = !!useDLE(getAccounts).data?.lichess;
  const source = useMemo((): ReplySource => {
    if (!signedIn) {
      return { from: 'maia', rating: isMaia(opponent) ? opponent : MAIA_RATINGS.at(-1)! };
    }
    return { from: 'lichess', band: explorerBand(opponent) };
  }, [signedIn, opponent]);
  const ask = useMemo(
    () => picked && line && { line, side: picked.side, source, lesson: picked },
    [picked, line, source],
  );
  const run = useSetupFinder(listing ? ask : undefined);
  const found = useMemo(
    () => run.setups.map((setup) => estimatedSetup(run.line, setup, source)),
    [run.line, run.setups, source],
  );
  return {
    run,
    found,
    from: !line ? 'none' : sameLine(line, shownLine) ? 'here' : 'elsewhere',
    source,
    onFind: () => picked && setFrom({ lesson: picked, line: shownLine }),
    onSave: (setup) => {
      if (id) void ctrl.fetch(saveSetup, { lesson: id, setup });
    },
  };
}

/**
 * What a cue's headline names that stays while the board is at it: the
 * mistake and its punishing reply as the scoresheet writes them, and how
 * often the opponent's band plays the mistake.
 */
function useCueFacts(lesson: Lesson, cue: Cue | undefined, band: number | undefined) {
  return useMemo(() => {
    if (!cue) return undefined;
    const [mistake, reply] = cue.line;
    return {
      mistake: sanAt(cue.before, mistake),
      reply: sanAt(cue.key, reply),
      share: candidates(lesson, cue.before, band).find(({ move }) => move.uci === mistake)?.share,
    };
  }, [lesson, cue, band]);
}
