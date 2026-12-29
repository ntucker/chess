import { useController, useDLE } from '@data-client/react';
import { type ComponentProps, use, useMemo, useReducer, useState } from 'react';

import type { Header } from '@/components/Header';
import { usePushUnlessNavigating } from '@/components/navigation';
import type { ScoresheetReview } from '@/components/ReviewLinks';
import type { ShareLink } from '@/components/ShareLink';
import type { Scoresheet } from '@/components/Scoresheet';
import type { ScoresheetOpener } from '@/components/ScoresheetPage';
import { sideNames } from '@/components/review/reviewView';
import type { BoardColumn } from '@/components/Stage';
import type { HeadlineProps } from '@/components/StatusHeadline';
import { gameLink, type GameLinkTarget } from '@/game/origin';
import { type Color, colorName, opposite, sanAt } from '@/game/replay';
import { type GameStore, useShownLine } from '@/game/useGame';
import {
  listsOpportunities,
  newsShown,
  showsStockfish,
  opportunitiesShown,
  shownRows,
} from '@/lesson/guidance';
import { candidateWords } from '@/lesson/candidateWords';
import type { ReachedCue } from '@/lesson/cue';
import { listProps } from '@/lesson/guideList';
import {
  creditsAt,
  type GameGuides,
  homeLesson,
  leftGuidesAt,
  neededGuides,
  shownLesson,
  wentOnFrom,
  type GuideFilter,
  filterGuides,
} from '@/lesson/guides';
import { countedBranches } from '@/lesson/guideWalk';
import { type Lesson, type Uci } from '@/lesson/lesson';
import { guideMarks } from '@/lesson/marks';
import {
  guidePath,
  latestOpening,
  lessonsFrom,
  openingAt,
  pickingMoves,
  sameLine,
  startsWith,
} from '@/lesson/openings';
import { cueGuide, rowLine, type OpportunityGuide } from '@/lesson/opportunityGuide';
import {
  bandPlayers,
  candidatesAgainst,
  explorerBand,
  isGuideRow,
  pathNames,
} from '@/lesson/select';
import { initialScreen, screenReducer } from '@/lesson/screen';
import { useLesson } from '@/lesson/useLesson';
import type { GuideAt } from '@/lesson/opportunityList';
import type { CountedLesson } from '@/lesson/opportunities';
import { useCountedLessons, useStepSources } from '@/lesson/useListSteps';
import {
  previewedCandidate,
  previewedGuideRow,
  previewedSetup,
  type NotePlace,
} from '@/lesson/view';
import { useListShares } from '@/lichess/useListShares';
import { rowFamily } from '@/opportunity/families';
import { MAIA_RATINGS } from '@/maia/ratings';
import { estimatedSetup, savedAmong, savedKey } from '@/opportunity/saved';
import { useSetupFinder } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import { describeOpponent, isMaia, type Opponent } from '@/opponent/opponent';
import { describePerson, noneCounted } from '@/components/opponent/words';
import { gamesIn, gamesOf, playedAt } from '@/profile/moves';
import type { NamedPerson, PersonChoice, PersonGames } from '@/profile/person';
import { profileKey } from '@/profile/profile';
import type { Mark } from '@/progress/progress';
import { getLichessSignedIn } from '@/resources/accounts';
import {
  getLessons,
  getShared,
  LessonIndexContext,
  type LessonId,
  missingLessons,
} from '@/resources/lesson';
import { LESSONS_DOWNLOAD } from '@/resources/lessonData';
import { usePlayedPerson } from '@/resources/profiles';
import { saveSetup, unsaveSetup, useGuidesPlayed, useSavedIn } from '@/resources/savedSetups';
import {
  opportunityHref,
  opportunityName,
  type PlayedGame,
  positionHref,
  reviewHref,
} from '@/review/address';
import { useSettings } from '@/settings/SettingsProvider';

import type { CandidateList } from './CandidateList';
import type { CueModel, OpportunityCard } from './CueCards';
import { type IdeaAside, type IdeaCard, noNotesText } from './IdeaCard';
import type { LessonControls } from './LessonControls';
import type { FinderProps, SavedProps } from './OpportunityList';
import type { OpportunityPanel } from './OpportunityPanel';
import type { TrapCard } from './TrapCard';
import { useCloseOpportunity, useRenameOpportunity } from './useOpeningsAddress';
import { useOpenedSetup } from './useOpenedSetup';
import { describeStatus, OPENINGS_TITLE, type Status, shownEnding } from './status';

/** What the lesson screen is given: the game held above it, and the guides it goes through. */
export interface LessonScreenInput {
  /** The guides the game goes through, their lessons as shipped (`useLoadedGuides`). */
  readonly guides: GameGuides;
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
  /** The game played elsewhere this one started from, while the moves on the board are still its moves. */
  readonly played?: PlayedGame;
  /** The opportunity the address opened from the list (`opportunityName`). */
  readonly opportunity?: string;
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
  readonly header: Pick<HeaderProps, 'place' | 'placeBesideName' | 'placeLink' | 'onRestart'>;
  readonly board: Pick<BoardColumnProps, 'game' | 'board' | 'onSwap' | 'player'> & {
    readonly rival: Pick<BoardColumnProps['rival'], 'name' | 'detail' | 'narrowDetail'>;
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
   * Past the guide, where Stockfish's moves or a person's stand in for the
   * guide's and no idea card shows, why: the headline's title and detail again, for a
   * narrow page to show in the idea pane's place.
   */
  readonly aside: ComponentProps<typeof IdeaAside> | null;
  /**
   * The moves played to the game's position (not one a pointed move
   * previews): its moves start again when they change. The position alone
   * wouldn't do: its idea names the move that led there.
   */
  readonly path: string;
  /** What the idea's pane tells: the path and the move pointed at, if any. */
  readonly ideaKey: string;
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
   * The list of the lesson's opportunities and the finder's, in Explore, as
   * its inputs (before a lesson is picked, the finder's alone): the list
   * works the lesson's rows out itself, once it shows, since a big lesson's
   * walk takes a moment. Null in Practice, unless an open guide
   * can be played (`opportunitiesShown`).
   * Not `opportunity`, the Practice card after the learner's move at a cue.
   */
  readonly opportunities: Omit<ComponentProps<typeof OpportunityPanel>, 'density' | 'shown'> | null;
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
 * The lesson `guides` shows at the board's position (`shownLesson`), played in
 * Explore or Practice, or where one is picked the openings of `side` alone:
 * everything the screen shows.
 */
export function useLessonScreen({
  guides: loadedGuides,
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
  const renameOpportunity = useRenameOpportunity();
  const index = use(LessonIndexContext);
  const [{ ply: shownPly }] = store;
  const savedIn = useSavedIn();
  const { shipped: shippedGuides, played: guides } = useGuidesPlayed(
    loadedGuides,
    savedIn,
    shownPly,
  );
  const { path: guidesPath } = shippedGuides;
  // The lesson whose opportunities the page lists, also stepped back to where it is picked.
  const picked = homeLesson(shippedGuides, shownPly);
  // `getLessons` loads by `LessonId`.
  const id = picked?.id as LessonId | undefined;
  // The lesson the whole game leads to, whichever the move shown is in: what a link to it names.
  const led = latestOpening(guidesPath) as LessonId | undefined;
  // What the opportunities read: the lesson's file; before one is picked, the openings alone.
  const shipped = picked ?? shippedGuides.openings;
  const { auto, opponent, profile: whom } = useSettings();
  // Whom the learner plays against: the opportunities' numbers count their games where they have some.
  const person = usePlayedPerson(whom);
  // Every lesson whose opportunities the page lists, and the one it names among them.
  const lessons = useCountedLessons({
    guides: shippedGuides,
    ply: shownPly,
    home: shipped,
    person,
    opponent,
  });
  const { lesson: counted, band } = lessons.find((each) => each.shipped === shipped)!;
  const [filtered, setGuideFilter] = useGuideFilter(lessons, shipped);
  const players = bandPlayers(shipped, opponent);
  const screen = useReducer(screenReducer, initialScreen);
  // Explore, or Practice with whether the run is clean.
  const [{ mode: modeState }] = screen;
  const { mode } = modeState;
  const listing = listsOpportunities(mode);
  const shownLine = useShownLine(store);
  const finder = useLessonFinder({ id, shipped, opponent, whom, shownLine, listing });
  const savedSetups = useMemo(() => savedAmong(lessons, savedIn), [lessons, savedIn]);
  const filteredSaves = useMemo(() => savedAmong(filtered, savedIn), [filtered, savedIn]);
  const saved: SavedProps = {
    setups: savedSetups,
    // In each guide that has it, or the next one's would take its row.
    onUnsave: (key) => {
      for (const { lesson, setups } of savedSetups) {
        if (setups.some((setup) => savedKey(setup) === key))
          void ctrl.fetch(unsaveSetup, { lesson: lesson.id, key });
      }
    },
  };
  // The set-up the address opened, as its guide: the lesson's, a saved one's or the finder's.
  // Its first measure goes on in Practice, whose run plays its walk once measured.
  const openedSetup = useOpenedSetup({
    id,
    shipped,
    counted,
    opened,
    onRename: renameOpportunity,
    saved,
    band,
    board: shownLine,
    practicing: mode === 'practice',
    found: finder.found,
  });
  const walk = openedSetup?.walk;
  // Practice plays the walk also where an opening is picked, so what it shows there is of its lesson.
  // The screen waits for each lesson its guides name (`useLoadedGuides`).
  const lesson =
    (walk && mode === 'practice' && homeLesson(guides, shownPly)) || shownLesson(guides, shownPly)!;
  const stepSources = useStepSources(lessons, savedSetups, shipped, finder.found);
  const {
    game,
    profile,
    replier,
    picking,
    place,
    view,
    guidance,
    lineCompleted,
    bookHere,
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
    // `played` holds only while the board has all of a game played elsewhere: nobody plays on from its end.
    playedThrough: !!played,
    walk,
    opened: openedSetup?.guide,
    stepSources,
    guides,
  });
  const { acts, opportunity } = guidance;
  // The screen's last hook: what follows is worked out from these, and the
  // React Compiler memoizes none of what a hook call splits.
  const cueFacts = useCueFacts(acts?.cue ?? opportunity, opponent, person);
  // Not `game`, which changes every move, so the header's restart changes only with `runsGuide`.
  const { newGame } = game;
  const learner = lesson.side;
  const rival = opposite(learner);
  const described = describeOpponent(opponent);
  // The list guesses their next move, as the game may have their last.
  const listGuesses = !!view.theirs && 'guesses' in view.theirs;
  const guessedBy = replier && listGuesses ? profileKey(replier) : game.guessedBy;
  const asPerson = replier && describePerson(replier, rival, shownLine, opponent, guessedBy);
  const shown = opportunitiesShown(mode, !!walk);
  // A Practice run inside an open guide starts once its opening is picked (`pickingMoves`):
  // nobody replies before that.
  const guideLine = walk && openedSetup?.guide.line;
  const runsGuide =
    mode === 'practice' && guideLine
      ? guideLine.slice(0, pickingMoves(guidePath(index, learner, guideLine)))
      : undefined;
  const preview = previewedCandidate(guidance.preview);
  const trap = guidance.trapIn === 'card' ? guidance.trap : undefined;
  const pastNote = (shown: NotePlace) => ({ shown, learner, playback });
  // The guide's note on the cue's mistake, once its punishment lands.
  const mistakeNote =
    guidance.trapIn === 'cue' && guidance.trap ? pastNote(guidance.trap.note) : undefined;
  const cueStatus = acts && cueFacts && { replied: acts.replied, payoff: acts.payoff, ...cueFacts };
  // A guide opens with the whole game where it is.
  const openGuide = ({ key, lesson: of, from }: GuideAt) => {
    const name = from ? opportunityName({ key, from, lesson: of }) : key;
    // A lesson's own is at that lesson's address; the learner's opens wherever the game is.
    const at = from ? id : (of as LessonId);
    push(opportunityHref(name, game.moves, game.ply, learner, at, played));
  };
  // The guide the cue's card opens, where the list shows.
  const guideOfCue =
    acts && listing ? cueGuide(lessons, acts.cue.before, openedSetup?.guide) : undefined;
  // The card is for notes, or for the notes of a candidate pointed at.
  // Only the guide's have any.
  const ideaCard =
    guidance.notes.length > 0 ||
    (guidance.candidates.length > 0 && view.candidates.some(isGuideRow));
  const names = pathNames(view.variation);
  const { result } = game.latest;
  const started = game.moves.length > 0;
  const path = shownLine.join(' ');
  const ending = shownEnding(
    { result, atLatest: game.atLatest, playing: !!playback.playing },
    learner,
  );
  const line = view.variation.at(-1);
  const words = candidateWords({ lesson, index, view, learner, picking });
  // Where lessons download, pointing at an opening, or picking up a piece that
  // plays one, starts loading its lesson, so playing it needn't wait. A
  // failure shows once the opening is picked.
  const loadAhead = (lessons: () => readonly LessonId[]) => {
    if (!LESSONS_DOWNLOAD) return;
    const ids = lessons();
    ids.forEach((lessonId) => ctrl.fetchIfStale(getLessons, [lessonId]));
    // The shared file too, where a line that picks one of them gets to a position of other guides.
    const lines = ids.flatMap((lessonId) => index[lessonId].lines);
    if (lines.some((picks) => neededGuides(guidePath(index, learner, picks.moves)).shared))
      ctrl.fetchIfStale(getShared, learner);
  };
  const pointOpening: typeof pointRow = (uci, time) => {
    loadAhead(() => words.openings(uci));
    pointRow(uci, time);
  };
  const onDrag: typeof board.onDrag = (drag) => {
    // Each report repeats the request, which fetchIfStale makes free.
    if (picking && drag) loadAhead(() => lessonsFrom(index, learner, view.key, drag.from));
    board.onDrag?.(drag);
  };

  // The opening's name opens the list of every opening, which marks where the board is.
  // From the line's id, which the React Compiler sees unchanged from move to move.
  const opening = openingAt(guidesPath, shownPly);
  const lineId = line?.id;
  const listLink = {
    href: {
      pathname: '/openings',
      params:
        opening === undefined ? {} : { lesson: opening, ...(lineId && { variation: lineId }) },
    },
    label: 'Every opening',
  } as const;

  const listed = listProps({
    shown: guidance,
    words,
    // Until Stockfish lists its own, the opportunities' moves are the side's.
    stepsHeading: words.heading,
    lesson,
    learner,
    opponent,
    view,
    book: bookHere,
    person,
    marks,
  });
  // A pick's wait shows on its row, so the headline and the list stay put; a
  // wait with no row shown for it (Back or Forward, a hidden rare move) is the headline's.
  const rows = listed ? shownRows({ ...listed, rareShown }) : [];
  const loadingMove =
    loading && rows.some(({ move }) => move.uci === pendingMove) ? pendingMove : undefined;
  const live = useListShares({
    line: shownLine,
    opponent,
    picking,
    stepsReady: stepSources !== undefined,
    rows,
    steps: guidance.steps,
    theirs: view.theirs,
  });
  const moves: LessonScreenModel['moves'] = listed
    ? {
        ...listed,
        live,
        rareShown,
        onShowRare: showRare,
        pointed: preview?.move.uci,
        loadingMove,
        playable: canPlay,
        onPlay: play,
        // `pointRow` stays the same from render to render, so a lesson's rows needn't draw again.
        onPoint: picking ? pointOpening : pointRow,
        onTabOut: leave,
      }
    : null;

  // The guide the game came through, where its line ended as another went on. An opened guide's
  // walk ends its own lines.
  const cameFrom = walk ? undefined : wentOnFrom(guides, view.line, view.ply);
  const wentOn = cameFrom && newsShown(view, cameFrom.ply) ? cameFrom.lesson : undefined;
  // The learner's last move, which the headline still tells of past the opponent's reply.
  const learnerPly = view.learnerToMove ? view.ply - 1 : view.ply;
  const left =
    !walk && mode === 'practice' && learnerPly > 0
      ? leftGuidesAt(guides, view.line, learnerPly)
      : undefined;
  const { pastGuide, news, ...headline } = describeStatus(view, {
    picking,
    loading: loading && loadingMove === undefined,
    title: lesson.title,
    names,
    rival: colorName(rival),
    engine: replier?.name ?? described.name,
    replying: game.replying,
    viewing: !game.atLatest,
    auto,
    canPlay,
    lineEnded: guidance.lineEnded,
    lineCompleted,
    wentOnFrom: wentOn?.title,
    left,
    startsRun,
    practice:
      modeState.mode === 'practice' ? { clean: modeState.clean, verdict: game.quality } : undefined,
    ending,
    cue: cueStatus,
  });
  // Where Stockfish's moves or a person's stand in for the guide's, a narrow page
  // tells why in the idea pane's place. A failure keeps the headline's.
  const aside =
    pastGuide && showsStockfish(mode) && !ideaCard && !game.error
      ? { title: pastGuide, detail: headline.detail }
      : null;
  const openedMarks =
    walk && openedSetup ? guideMarks(walk, progress, openedSetup.guide) : NO_MARKS;

  return {
    title: `${lesson.title} · Opening Night`,
    header: {
      // Only the latest line's name and its parent's, since the path won't fit a narrow page.
      place: picking
        ? { name: OPENINGS_TITLE }
        : { name: names.at(-1) ?? lesson.title, parent: names.at(-2) },
      // A wide page shows it beside the app's name too, where its link leads to the other lines.
      placeBesideName: true,
      placeLink: listLink,
      // Back to the start position, from the side the learner plays, in the same mode;
      // in Practice inside a guide, to its opening picked, so a clean run starts there.
      onRestart: () => newGame(runsGuide),
    },
    board: {
      game,
      rival: {
        // An imported game's moves are its players', not the guide's: the bar names them as its review does.
        ...(played?.players
          ? {
              name: sideNames(learner, played.players)[rival],
              detail: colorName(rival),
              narrowDetail: '',
            }
          : {
              name: profile?.name ?? colorName(rival),
              detail: asPerson?.lead ?? `The guide's moves, then ${described.lead.toLowerCase()}`,
              // A phone's bar has room for little beside the strength, whose control says how it plays.
              narrowDetail: asPerson?.marker ?? '',
            }),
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
        href: reviewHref(game.moves, learner, led, { ...played, mode }),
        started,
        // An imported game's review ends it as its result says, not by a resignation.
        resigns: played?.result ? undefined : game.toMove,
      },
      offered: !!ending,
    },
    share: { href: started ? positionHref(game.moves, game.ply, learner, led, played) : undefined },
    link: gameLink(played?.from),
    aside,
    path,
    ideaKey: `${path} ${preview?.move.uci ?? ''}`,
    moves,
    idea: ideaCard
      ? {
          title: preview ? `If ${preview.san}` : 'The idea',
          leadsTo: preview && words.inGuide.leadsTo(preview),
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
            guide: guideOfCue && {
              guide: guideOfCue.guide,
              onOpen: () => openGuide({ key: guideOfCue.guide.key, lesson: guideOfCue.lesson }),
            },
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
    opportunities: shown
      ? {
          lessons: filtered,
          home: shipped,
          filter: {
            lessons,
            onChange: setGuideFilter,
            picking: guidesPath.steps[shownPly].picking,
          },
          loading: missingLessons(shippedGuides, guidesPath.steps[shownPly].guides),
          line: shownLine,
          progress,
          players,
          person,
          unmet:
            person &&
            noneCounted(
              person,
              filtered.map((each) => each.lesson),
              shownLine,
              players,
            ),
          // A history entry of its own, so Back returns to the game as left
          // (`useOpeningsGame`). A row's line replaces the game, an imported
          // one's players with it; a guide opens with the whole game where it is.
          onOpen: (line, { key, lesson: of }) =>
            push(opportunityHref(key, line, line.length, learner, of as LessonId)),
          onGuide: openGuide,
          opened: openedSetup &&
            place && {
              bookmark: openedSetup.bookmark,
              measure: openedSetup.measure,
              person: guidePerson(person, openedSetup.source),
              source: openedSetup.source,
              onBack: closeOpportunity,
              ...(shown === 'all'
                ? {
                    shown,
                    guide: openedSetup.guide,
                    marks: openedMarks,
                    meters: openedSetup.meters,
                    doubt: openedSetup.doubt,
                    place,
                    familyOf: (reply) => rowFamily(counted, band, openedSetup.guide, reply),
                    onJump: (path) => jumpTo(store, openedSetup.guide, path),
                    previewed: previewedGuideRow(guidance.preview),
                    onPreview: pointOpportunity,
                    onPreviewEnd: leave,
                  }
                : // Only a guide with a walk shows its branches (`opportunitiesShown`).
                  {
                    shown,
                    // Its name and idea would give the trap away.
                    guide: { key: openedSetup.guide.key, entering: openedSetup.guide.entering },
                    replies: countedBranches(walk!, openedSetup.guide, openedMarks),
                    noTrap: !openedSetup.guide.cause,
                  }),
            },
          previewed: previewedSetup(guidance.preview),
          onPreview: pointOpportunity,
          onPreviewEnd: leave,
          saved: { ...saved, setups: filteredSaves },
          finder,
        }
      : null,
    trap: trap
      ? {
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
    sources: creditsAt(guides, view.ply),
    onLeave: leave,
  };
}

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

/** Those of `lessons` whose opportunities the list shows, all until the learner filters them, and filtering them. */
function useGuideFilter(lessons: readonly CountedLesson[], home: Lesson) {
  const [filter, setFilter] = useState<GuideFilter>('all');
  const filtered = useMemo(() => filterGuides(lessons, home, filter), [lessons, home, filter]);
  return [filtered, setFilter] as const;
}

/**
 * The set-up estimate (`useSetupFinder`) for the opportunity list: run from the
 * position the board showed when the learner last asked, while `listing`.
 * The replies it reads are `whom`'s own games where a person is played
 * against, with Maia's where they have none; with nobody chosen, lichess's
 * games in the opponent's band when the learner signed in with lichess, else
 * Maia's. Maia plays at the opponent's rating: against an engine, its top
 * network, and lichess's band is the one at the engine's estimate. Another
 * lesson, or side before one is picked, starts with none; back where the
 * learner asked, the run goes on.
 */
function useLessonFinder({
  id,
  shipped,
  opponent,
  whom,
  shownLine,
  listing,
}: {
  readonly id: LessonId | undefined;
  /** The lesson picked, as shipped, or the openings of the learner's side before one is. */
  readonly shipped: Lesson;
  readonly opponent: Opponent;
  /** The person played against, whose replies the run then reads. */
  readonly whom: PersonChoice | undefined;
  readonly shownLine: readonly Uci[];
  readonly listing: boolean;
}): FinderProps {
  const ctrl = useController();
  const [from, setFrom] = useState<{ readonly lesson: Lesson; readonly line: readonly Uci[] }>();
  const asked = from?.lesson === shipped ? from : undefined;
  // Until the device answers, Maia's: a run starts only once the learner asks.
  const signedIn = !!useDLE(getLichessSignedIn).data;
  const source = useMemo((): ReplySource => {
    const rating = isMaia(opponent) ? opponent : MAIA_RATINGS.at(-1)!;
    if (whom) {
      const { site, name, also, speed } = whom;
      return { from: 'person', site, name, also, speed, rating };
    }
    return signedIn ? { from: 'lichess', band: explorerBand(opponent) } : { from: 'maia', rating };
  }, [signedIn, opponent, whom]);
  const ask = useMemo(() => from && { ...from, side: from.lesson.side, source }, [from, source]);
  // The run keeps its deeper searches by `ask`, so `ask` stays while the learner is elsewhere.
  const run = useSetupFinder(asked && listing ? ask : undefined);
  const found = useMemo(
    () => run.setups.map((setup) => estimatedSetup(run.line, setup, source)),
    [run.line, run.setups, source],
  );
  return {
    run,
    found,
    from: !asked ? 'none' : sameLine(asked.line, shownLine) ? 'here' : 'elsewhere',
    source,
    onFind: () => setFrom({ lesson: shipped, line: shownLine }),
    onSave: id ? (setup) => void ctrl.fetch(saveSetup, { lesson: id, setup }) : undefined,
  };
}

/**
 * Whose replies an opened guide lists: the person it was measured against,
 * for one saved or found, whoever is played against now; `chosen`, the one
 * played against, for a lesson's own, which `personLesson` counts by them.
 */
const guidePerson = (chosen: NamedPerson | undefined, source: ReplySource | undefined) =>
  !source ? chosen : source.from === 'person' ? source : undefined;

/**
 * What a cue's headline names that stays while the board is at it: the
 * mistake and its punishing reply as the scoresheet writes them, and how
 * often the opponent's band plays the mistake, or the `person` played against did.
 */
function useCueFacts(
  cue: ReachedCue | undefined,
  opponent: Opponent,
  person: PersonGames | undefined,
) {
  return useMemo(() => {
    if (!cue) return undefined;
    const [mistake, reply] = cue.line;
    const theirs = person ? playedAt(person.games, cue.before) : [];
    return {
      mistake: sanAt(cue.before, mistake),
      reply: sanAt(cue.key, reply),
      share: candidatesAgainst(opponent, cue.guides, cue.before).find(
        ({ move }) => move.uci === mistake,
      )?.share,
      person:
        person && theirs.length
          ? {
              name: person.name,
              speed: person.speed,
              games: gamesOf(theirs, mistake),
              of: gamesIn(theirs),
            }
          : undefined,
    };
  }, [cue, opponent, person]);
}
