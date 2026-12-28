import { AsyncBoundary, useFetch, useSuspense } from '@data-client/react';
import { use, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BrowserOnly } from '@/components/BrowserOnly';
import { haptic } from '@/components/haptics';
import { NewVersionPage } from '@/components/NewVersion';
import { OpponentPicker, useOpponentDownload } from '@/components/OpponentPicker';
import type { PhonePage } from '@/components/PhonePages';
import { ScoresheetOpener } from '@/components/ScoresheetPage';
import { resetListener } from '@/components/resetListener';
import { FootnoteLink } from '@/components/FootnoteLink';
import { LoadingProgram } from '@/components/LoadingProgram';
import { BoardColumn, BoardColumnPlaceholder, Stage } from '@/components/Stage';
import { StatusHeadline } from '@/components/StatusHeadline';
import type { StillGame } from '@/components/StillBoard';
import { useBackToReview } from '@/components/useBackToReview';
import { useLongWait } from '@/components/useLongWait';
import { useNavigating } from '@/components/navigation';
import { usePages } from '@/components/usePages';
import { NewVersionError } from '@/files/newVersion';
import { getLessons, isLessonId, LessonIndexContext } from '@/resources/lesson';
import { getProgress } from '@/resources/progress';
import type { OpeningsParams } from '@/review/address';
import { DEFAULT_SETTINGS } from '@/settings/settings';
import { useLayout } from '@/theme/Narrow';

import { AutoPlay } from './AutoPlay';
import { type LessonPageName, PhoneLesson } from './layouts/PhoneLesson';
import { WideLesson } from './layouts/WideLesson';
import { BarControls, modeRoom, type ModeRoom } from './LessonControls';
import { LessonSettings } from './LessonSettings';
import { LOADING, OPENINGS_TITLE } from './status';
import { SourceCredits } from './SourceCredits';
import { type LessonScreenInput, useLessonScreen } from './useLessonScreen';
import { useBackFromOpportunity } from './useOpeningsAddress';
import { type Address, startOf, useOpeningsGame } from './useOpeningsGame';

/**
 * The openings as a page: the start position, where the learner picks a
 * side and an opening by its moves (src/lesson/openings.ts), then that
 * opening's lesson. `id` is the lesson the address names (`/lesson/<id>`), none at the
 * start. The exported HTML holds only its frame: lessons load in the
 * browser, since reading one during the export hangs it.
 */
export function LessonPage({
  id,
  entry,
  ...at
}: OpeningsParams & {
  /** The history entry the address is (`useOpeningsGame`). */
  readonly entry?: string;
}) {
  const index = use(LessonIndexContext);
  if (id !== undefined && !isLessonId(id)) {
    return <LessonMissing message="There is no lesson here." />;
  }
  // The export knows the lesson's address but not its search params: the
  // lesson's first line, or at the start, the default side, which the page's
  // head turns around before the first paint for a learner who saved the other.
  return (
    <BrowserOnly
      fallback={
        id === undefined ? (
          <LessonLoading
            still={{ moves: [], orientation: DEFAULT_SETTINGS.side, turnsWithSavedSide: true }}
          />
        ) : (
          <LessonLoading
            eyebrow={index[id].title}
            still={{ moves: startOf(index, { address: id }).moves, orientation: index[id].side }}
          />
        )
      }
    >
      <Openings at={{ ...at, address: id }} entry={entry} />
    </BrowserOnly>
  );
}

/**
 * One game across every opening: its first moves pick the lesson, which
 * loads once picked. The game is held here, above the boundary, so its moves
 * stay while the lesson loads, and stepping back to the start to pick
 * another opening carries on the same game. The screen stays too, so the
 * mode chosen carries over; a Practice run restarts at the learner's first
 * move anyway, and what the learner points at belongs to a position.
 *
 * The address follows the lesson picked (`useOpeningsGame`), so a reload
 * reopens it and the browser's Back returns to the start.
 */
function Openings({ at, entry }: { readonly at: Address; readonly entry?: string }) {
  const { store, guiding, lesson, side, playAs, pending, pendingMove, played, settingParams } =
    useOpeningsGame(at, entry);
  // A navigation in a transition (the browser's Back or Forward) keeps the page
  // up while the next one loads its lesson: a long one says so too. It changes
  // nothing else, so the board, maybe hidden by then, doesn't redraw. The
  // address setting its params in its own entry loads nothing, however long a slow
  // phone takes to draw it.
  const navigating = useNavigating() && !settingParams;
  const loading = useLongWait(pending || navigating);
  // A failed lesson clears once the page shows another (Back to the start).
  // A `key` would remount the page and lose the game, so the boundary resets.
  const resetOnLesson = useMemo(() => resetListener(lesson), [lesson]);
  const index = use(LessonIndexContext);
  const [game] = store;
  return (
    <AsyncBoundary
      // Untitled: React renders this fallback, uncommitted, whenever a lesson
      // loads in the background, and the tab's title would take it.
      fallback={
        <LessonLoading
          untitled
          eyebrow={lesson && index[lesson].title}
          still={{ moves: game.moves.slice(0, game.ply), orientation: side }}
        />
      }
      errorComponent={LessonFailure}
      listen={resetOnLesson}
    >
      <LessonScreen
        guiding={guiding}
        opportunity={at.opportunity}
        side={side}
        onPlayAs={playAs}
        store={store}
        pending={pending}
        pendingMove={pendingMove}
        loading={loading}
        played={played}
      />
    </AsyncBoundary>
  );
}

/**
 * The lesson the game is in (`guiding`) played on the board, in Explore or
 * Practice, or before one is picked, the openings of `side` alone. It loads
 * every lesson the game goes through, since each labels the moves played in
 * it. It asks which layout the panel takes (`useLayout`), as only a screen
 * may: the frame around it, which pre-renders, takes its parts from narrow.css.
 */
function LessonScreen({
  guiding: { guides, at },
  onPlayAs,
  ...input
}: Omit<LessonScreenInput, 'guides' | 'at'> & Pick<ReturnType<typeof useOpeningsGame>, 'guiding'>) {
  const phone = useLayout() === 'phone';
  // The progress loads beside the lesson, rather than once it has loaded.
  useFetch(getProgress);
  const lessons = useSuspense(getLessons, guides.length ? guides.map(({ id }) => id) : null);
  const loaded = useMemo(
    () => guides.map(({ ply }, n) => ({ lesson: lessons![n], ply })),
    [guides, lessons],
  );
  const model = useLessonScreen({ guides: loaded, at, onPlayAs, ...input });
  // The settings sheet, from a phone's header or a wide page's bar, and a phone's pages under the board.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Where the player's bar has no room for the mode, the settings hold it.
  const [room, setRoom] = useState<ModeRoom>('labels');
  const { page, show } = usePages<PhonePage<LessonPageName>>(
    'lesson',
    phone,
    model.opportunities ? [] : ['opportunities'],
    // An opened opportunity's guide is its own history entry, on the list's page: Back leaves it first.
    model.opportunities?.opened ? 'opportunities' : undefined,
  );
  const scoresheetShown = page === 'scoresheet';
  // Not before the first move; but a scoresheet showing stays, since a new game empties it.
  const scoresheetReachable = scoresheetShown || model.stepper.started;
  // An opportunity opened pops first, back to the game it was opened from.
  const fromOpportunity = useBackFromOpportunity();
  const toReview = useBackToReview();
  const back = fromOpportunity ?? toReview;
  const opponentDownload = useOpponentDownload();
  const openSettings = () => {
    haptic('sheetOpened');
    setSettingsOpen(true);
  };

  return (
    <Stage
      paged
      panel={phone ? undefined : 'fitted'}
      title={model.title}
      header={{
        ...model.header,
        back,
        importsGames: true,
        // A phone's header opens the sheet; a wide page's player bar does (`BarControls`).
        narrowButton: {
          icon: 'settings-outline',
          label: 'Settings',
          onPress: openSettings,
          holdsHeaderChoices: true,
        },
      }}
      // A wide page credits the lesson's sources and links the licenses at its foot; a phone, in its
      // settings sheet.
      footer={
        phone ? undefined : (
          <>
            <SourceCredits sources={model.sources} />
            <FootnoteLink href="/licenses">Licenses</FootnoteLink>
          </>
        )
      }
      board={
        <BoardColumn
          {...model.board}
          rival={{
            ...model.board.rival,
            detailControl: <OpponentPicker />,
            download: opponentDownload,
            children: <AutoPlay />,
          }}
          // A wide page keeps the mode, and the gear to the other settings, under the board.
          player={
            phone
              ? model.board.player
              : {
                  ...model.board.player,
                  children: (
                    <BarControls {...model.settings} onSettings={openSettings} room={room} />
                  ),
                  onRoom: (width) => setRoom(modeRoom(width)),
                }
          }
          // The sheet closes with a drag down, so a flick up from the bar under the board opens it too.
          onFlickUp={phone ? openSettings : undefined}
          stepperMiddle={
            <ScoresheetOpener
              san={model.stepper.san}
              ply={model.stepper.ply}
              disabled={!scoresheetReachable}
              open={scoresheetShown}
              onToggle={() => show(scoresheetShown ? 'lesson' : 'scoresheet')}
            />
          }
        />
      }
      program={
        <>
          {phone ? (
            <PhoneLesson
              model={model}
              page={page}
              onPage={show}
              scoresheetReachable={scoresheetReachable}
            />
          ) : (
            <WideLesson model={model} />
          )}
          <LessonSettings
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            learner={model.learner}
            onPlayAs={onPlayAs}
            sources={model.sources}
            modeInBar={!phone && room !== 'none'}
            {...model.settings}
          />
        </>
      }
    />
  );
}

/** The lesson page when its lesson failed to load. */
function LessonFailure({ error }: { readonly error: Error }) {
  if (error instanceof NewVersionError) {
    return <NewVersionPage detail="Reload to open the lesson. Your progress in it stays." />;
  }
  return <LessonMissing message={error.message} />;
}

/**
 * The lesson page before the lesson arrives: its board `still` and the
 * outline of its panel under `eyebrow` (none: the openings); `untitled`
 * leaves the tab's title as it is.
 */
function LessonLoading({
  untitled,
  eyebrow = OPENINGS_TITLE,
  still,
}: {
  readonly untitled?: boolean;
  readonly eyebrow?: string;
  readonly still: StillGame;
}) {
  return (
    <Stage
      title={untitled ? undefined : `${eyebrow} · Opening Night`}
      // As the lesson's header will name it: a phone's header carries the panel's eyebrow.
      header={{ place: { name: eyebrow }, placeBesideName: true }}
      board={<BoardColumnPlaceholder still={still} />}
      program={<LoadingProgram eyebrow={eyebrow} label={LOADING.detail} />}
      // As wide as the lesson's, which it can't know is fitted before there's a window.
      panel="wide"
    />
  );
}

/** The lesson page when its lesson can't be shown, and why. */
function LessonMissing({ message }: { readonly message: string }) {
  return (
    <Stage
      title="Lesson · Opening Night"
      board={<BoardColumnPlaceholder />}
      program={
        <View style={styles.placeholder}>
          <StatusHeadline
            eyebrow="Lesson"
            title="Curtain stays down."
            detail={message}
            news="all"
          />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({ placeholder: { minHeight: 200 } });
