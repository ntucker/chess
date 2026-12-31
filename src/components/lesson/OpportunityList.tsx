import {
  Badge,
  Button,
  Inline,
  Pressable,
  Spinner,
  Stack,
  Surface,
  Text,
  useTheme,
} from '@reactive/silk-native';
import { Fragment, useDeferredValue, useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { type IconAction, IconActions } from '@/components/IconActions';
import { Notation } from '@/components/Notation';
import { useSpokenHint } from '@/components/SpokenHint';
import { HEADING_INFO_SIZE, HeadingTip, InfoMark, Tip } from '@/components/Tip';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { markId } from '@/lesson/mistakes';
import { personAhead } from '@/lesson/opportunities';
import {
  countsOnce,
  type LessonRow,
  lessonRows,
  type OpportunityRow,
  opportunityRows,
  type OpportunityRows,
} from '@/lesson/opportunityList';
import { opportunityKey, sameOpportunity } from '@/lesson/peek';
import type { Walked } from '@/lesson/routeWalk';
import type { SetupPreview } from '@/lesson/view';
import { type OwnSetup, type SavedSetup, sourceId, sourceShares } from '@/opportunity/saved';
import { bandRatings } from '@/lichess/explorer';
import type { SetupRun } from '@/opportunity/useFinder';
import { estimateSource, type ReplySource } from '@/opportunity/walk';
import { gameNoun, type NamedPerson } from '@/profile/person';
import type { MarkedPositions } from '@/progress/progress';
import { type Density, FadingScroll } from '@/theme/Narrow';
import { fonts } from '@/theme/theme';
import { touchTarget } from '@/theme/touch';
import { plural } from '@/words';

import { GuideCaption, RouteWay, spokenCause, spokenWay, STOPPED_SHORT } from './OpportunityGuide';
import { COLUMNS, MATE_MARK, Meters, metersRow, spokenMeters } from './OpportunityMeters';
import { forgetAction, saveAction } from './bookmark';
import { DOUBT_TIPS, DoubtMark, spokenPlayed } from './PlayedCount';
import { PointingArea } from './PointingArea';
import { MarkSlot, SPOKEN_MARKS } from './ProgressMark';
import { usePreviewPress } from './usePreviewPress';
import { Icon } from '@/components/Icon';

interface Props {
  readonly lesson: Lesson;
  /** The lesson as its file has it, whose lines Practice plays: the rows' marks are of them. */
  readonly shipped: Lesson;
  /** The opponent's rating band (`opponentBand`), which ranks the rows. */
  readonly band: number | undefined;
  /** The board's moves from the lesson's start: the rows are the mistakes still ahead, reached from there. */
  readonly line: readonly Uci[];
  /** The side's marks (`sideMarks`), which each row's own is worked out from. */
  readonly progress: MarkedPositions;
  /** Whose games the counts are (`bandPlayers`), for the heading's tooltip. */
  readonly players: string | undefined;
  /** The person played against, whose games count first (`personLesson`). */
  readonly person?: NamedPerson;
  /** Why the board is in none of the person's games, where it isn't: said while none counts further on either (`personAhead`). */
  readonly unmet?: string;
  /** The learner picks a row: the game opens it. */
  readonly onOpen: OpenOpportunity;
  /**
   * The learner picks a set-up with a guide (`OpportunityRow.press`), or the
   * set-ups further down its guide: its guide opens in the list's place, as a
   * history entry of its own, with the game where it is. `from` says a saved
   * or found one's, not the lesson's.
   */
  readonly onGuide: (opportunity: PositionKey, from?: OwnSetup['from']) => void;
  /** The set-up the board previews, whose row shows as pointed at. */
  readonly previewed?: SetupPreview;
  /** How far the board has walked to it, which its row's caption follows. */
  readonly walk?: Walked;
  /** The learner hovers, holds or focuses a row: the board previews its set-up. */
  readonly onPreview: (setup: SetupPreview) => void;
  /**
   * The mouse or focus leaves the list (`PointingArea`), or the finger
   * holding a row lifts: the preview ends.
   */
  readonly onPreviewEnd: () => void;
  /** The set-ups the learner saved on this lesson, which follow the lesson's own. */
  readonly saved: SavedProps;
  /** The set-up estimate run from a position of the board (`useSetupFinder`), whose rows follow the saved ones. */
  readonly finder: FinderProps;
  /**
   * `compact`, a phone's page: the rows alone, which the page scrolls.
   * `comfortable`, a wide panel: a heading over the rows on a card.
   */
  readonly density: Density;
}

/**
 * Opens a row's opportunity, `opportunity` (`OpportunityRow.key`), as a history
 * entry of its own (`opportunityHref`): the game plays `line` (`OpportunityRow.press`).
 */
export type OpenOpportunity = (line: readonly Uci[], opportunity: PositionKey) => void;

/** The learner's saved set-ups, and forgetting one. */
export interface SavedProps {
  readonly setups: readonly SavedSetup[];
  /** Forgets the saved set-up at `key` (`savedKey`). */
  readonly onUnsave: (key: PositionKey) => void;
}

/** How a run of the set-up estimate is going. */
type FinderStatus = Pick<SetupRun, 'running' | 'retry' | 'more'>;

/** The finder's part of the list. */
export interface FinderProps {
  /** How its run is going; its set-ups are `found`. */
  readonly run: FinderStatus;
  /**
   * Where it runs from: nowhere yet on this lesson, the position the board
   * shows, or another one (its set-ups are from there).
   */
  readonly from: 'none' | 'here' | 'elsewhere';
  /** Where its replies come from (`FinderAsk.source`), named on its source chip. */
  readonly source: ReplySource;
  /** Its set-ups as the device would save each (`estimatedSetup`), best first. */
  readonly found: readonly SavedSetup[];
  /** Runs the finder from the position the board shows. */
  readonly onFind: () => void;
  /** Saves one of its set-ups, as the device keeps it (`estimatedSetup`): none before a lesson is picked, since each is saved under its lesson. */
  readonly onSave?: (setup: SavedSetup) => void;
}

/**
 * The lesson's opportunities (`lessonOpportunities`), one row each: first
 * its measured set-ups, best first, each its name over its entering move,
 * or its entering move over the two moves before it, a press playing up to
 * that move for the learner to play it; then its marked mistakes no set-up
 * holds, best first, each its name over the mistake, or the mistake over the
 * two moves before it, a press playing Act I and handing the learner the
 * board at the cue. Each row shows three meters: Set up (how often the
 * learner's games get there), Trapped (how often the opponent then errs) and
 * Gain (what each time adds to the learner's winning chances); its rank
 * multiplies them, and the two parts rank apart. A row's progress mark, the
 * one its move's row has in the candidate list, leads its moves. Hovering,
 * holding or focusing a row previews its set-up on the board (`SetupPreview`);
 * pressing it opens it (`onOpen`), and Back returns to the game before. After them,
 * the learner's saved set-ups (`SavedPart`), then the set-up estimate's
 * (`FinderPart`): run from the board's position, its set-ups join nearest
 * first and sharpen as Stockfish searches, ranked apart, since their numbers
 * are estimates. `opportunityRows` says which rows it lists, each set-up once;
 * a saved or found row opens the same guide as a lesson's, and its bookmark
 * forgets or saves it.
 */
export function OpportunityList({
  lesson,
  shipped,
  band,
  line,
  progress,
  players,
  person,
  unmet,
  onOpen,
  onGuide,
  previewed,
  walk,
  onPreview,
  onPreviewEnd,
  saved,
  finder,
  density,
}: Props) {
  // Worked out after the screen shows, and again after a change of lesson,
  // band, person, the board's position or progress, since a big lesson's walk takes a moment.
  const asked = useMemo(
    () => ({ lesson, shipped, band, line, progress, unmet, person, players }),
    [lesson, shipped, band, line, progress, unmet, person, players],
  );
  const shown = useDeferredValue<typeof asked | undefined>(asked, undefined);
  const labelled = useLabelled();
  const compact = density === 'compact';
  const styles = compact ? COMPACT : COMFORTABLE;
  // What every row does when pressed or pointed at.
  const actions: RowActions = {
    styles,
    density,
    previewed,
    walk,
    onOpen,
    onGuide,
    onPreview,
    onPreviewEnd,
    onSave: finder.onSave,
    onUnsave: saved.onUnsave,
  };
  // Each row reads its line: once per list, not per preview.
  const ofLesson = useMemo(() => (shown ? lessonRows(shown) : NONE), [shown]);
  // Until the list is worked out, the board alone says whether the person's games count.
  const listed = shown ?? asked;
  const doubt = useMemo(
    () => (shown?.unmet && personAhead(shown.lesson, shown.line) ? undefined : listed.unmet),
    [shown, listed.unmet],
  );
  // Once per run's answer and change of the saved set-ups, not per render.
  const rows = useMemo(
    () => opportunityRows(ofLesson, saved.setups, finder.found, listed.line),
    [ofLesson, saved.setups, finder.found, listed.line],
  );
  // A lesson that marks none of the opponent's mistakes lists the saved and the finder's alone.
  const list = (
    <>
      {rows.lesson.map((row) => (
        <Fragment key={markId(row.setup.at, row.setup.mistake ?? '')}>
          <Row row={row} actions={actions} />
          {row.nested.map((child) => (
            <Row key={child.key} row={child} actions={actions} indented />
          ))}
          {row.further ? <FurtherRow row={row} actions={actions} /> : null}
        </Fragment>
      ))}
      <SavedPart groups={rows.saved} actions={actions} />
      <FinderPart finder={finder} rows={rows.found} actions={actions} />
    </>
  );
  // The column heads show only where some row does.
  const anyRow = rows.lesson.length > 0 || rows.saved.length > 0 || rows.found.length > 0;
  return (
    <PointingArea onLeave={onPreviewEnd} style={compact ? undefined : STATIC.fill}>
      <Stack style={compact ? STATIC.compact : [labelled, STATIC.fill]}>
        <View style={[STATIC.line, STATIC.headWrap]}>
          <ListHeading players={listed.players} person={doubt ? undefined : listed.person} />
          {doubt ? <DoubtMark tip={doubt} /> : null}
          {anyRow ? <ColumnHeads styles={styles} /> : null}
        </View>
        {compact ? (
          <View>{list}</View>
        ) : (
          <Surface elevation="sunken" border="subtle" radius="md" style={STATIC.card}>
            {/* A long list scrolls in its card, in the height the panel gives it. */}
            <FadingScroll style={STATIC.scroll} contentStyle={STATIC.cardRows}>
              {list}
            </FadingScroll>
          </Surface>
        )}
      </Stack>
    </PointingArea>
  );
}

/**
 * The list's place on a wide panel in Practice, which hides it: its heading
 * over an empty card saying so, so the column reads as the list's and not as
 * a gap.
 */
export function OpportunityPlaceholder() {
  const labelled = useLabelled();
  const { color } = useTheme().theme.semantic;
  return (
    <Stack style={[labelled, STATIC.fill]}>
      <ListHeading />
      <Surface elevation="sunken" border="subtle" radius="md" style={STATIC.placeholder}>
        <Icon name="sparkles" size={20} color={color.textSecondary} />
        <Text role="body" tone="secondary" style={STATIC.placeholderText}>
          Practice hides them: they name the answers. Explore shows them.
        </Text>
      </Surface>
    </Stack>
  );
}

/** The list's heading, its tip saying what the list holds. */
function ListHeading({ players, person }: Partial<Pick<Props, 'players' | 'person'>>) {
  return (
    <HeadingTip tip={listTip(countedPlayers(players, person))} style={STATIC.heading}>
      <Eyebrow>Opportunities</Eyebrow>
    </HeadingTip>
  );
}

/** The saved set-ups' rows, one group per source under its own heading and source chip. */
function SavedPart({
  groups,
  actions,
}: {
  readonly groups: OpportunityRows['saved'];
  readonly actions: RowActions;
}) {
  return groups.map(({ source, rows }) => (
    <View key={sourceId(source)}>
      <Inline gap="2" align="center" style={[actions.styles.finder, STATIC.finderHead]}>
        <HeadingTip tip={SAVED_TIP}>
          <Eyebrow>Saved</Eyebrow>
        </HeadingTip>
        <SourceChip source={source} />
      </Inline>
      {rows.map((row) => (
        <Row key={row.key} row={row} actions={actions} />
      ))}
    </View>
  ));
}

const SAVED_TIP =
  'Set-ups you saved, kept on this device with their lines. The lesson plays each mistake like its own: your cue, then your answer.';

/**
 * The set-up estimate's part of the list: its heading, source chip and
 * button (`finderAction`), then its set-ups best first (`rows`). A spinner
 * shows while it runs.
 */
function FinderPart({
  finder: { run, found, from, source, onFind },
  rows,
  actions,
}: {
  readonly finder: FinderProps;
  readonly rows: OpportunityRows['found'];
  readonly actions: RowActions;
}) {
  const { styles } = actions;
  // Done where it runs from: it found nothing, or an answer failed (the button retries). What it
  // found that lists above as a lesson's or saved row counts as found.
  const done = from === 'here' && !run.running;
  const note = !done
    ? undefined
    : run.retry
      ? STOPPED_SHORT
      : found.length
        ? undefined
        : run.more
          ? 'No opportunity found nearby.'
          : 'No opportunity found from here.';
  return (
    <View>
      <Inline gap="2" align="center" style={[styles.finder, STATIC.finderHead]}>
        <HeadingTip tip={FINDER_TIP}>
          <Eyebrow>{from === 'elsewhere' ? 'From another position' : 'From this position'}</Eyebrow>
        </HeadingTip>
        <SourceChip source={source} />
        {run.running ? (
          <Tip tip={SEARCHING_TIP}>
            <Spinner size="sm" tone="accent" label="Searching for set-ups" />
          </Tip>
        ) : null}
        <View style={STATIC.grow} />
        <IconActions actions={[finderAction(from, run, onFind)]} />
      </Inline>
      {/* Each set-up is entered into its own position (the estimate keeps one per position), so `key` keys its row. */}
      {rows.map((row) => (
        <Row key={row.key} row={row} actions={actions} />
      ))}
      {note ? (
        <Text role="caption" tone="secondary" style={[styles.finder, STATIC.empty]}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The finder's button: run it from the board's position; where it already
 * runs from there and stopped, try the failed answers again, or else search
 * past its budget; disabled while it runs or once it is done.
 */
function finderAction(
  from: FinderProps['from'],
  run: FinderStatus,
  onFind: () => void,
): IconAction {
  if (from !== 'here') return { icon: 'search', tip: FIND_TIP, onPress: onFind };
  if (run.retry && !run.running) return { icon: 'refresh', tip: 'Try again', onPress: run.retry };
  if (run.more) return { icon: 'play-forward', tip: DEEPER_TIP, onPress: run.more };
  return { icon: 'search', tip: FIND_TIP };
}

const FIND_TIP = 'Find set-ups from this position';

const DEEPER_TIP =
  'Search deeper: the search stopped after the nearest positions, and this carries on past them';

const SEARCHING_TIP =
  'Searching on this device: the likeliest set-ups show within seconds, and the numbers sharpen as Stockfish looks deeper.';

const FINDER_TIP =
  "Looks for set-ups from the board's position, on this device: moves of yours after which the other side often goes wrong. Each is estimated from Stockfish's quick look at the replies players are likely to make, nearest first.";

/** Names the source of a run's numbers, explained in its tooltip (`sourceChip`). */
function SourceChip({ source }: { readonly source: ReplySource }) {
  const chip = sourceChip(source);
  return (
    <Tip tip={chip.tip}>
      <Badge variant="soft" tone="neutral" size="sm">
        {chip.label}
      </Badge>
    </Tip>
  );
}

/** A source chip's words: whose replies, and what they are (counted games, or Maia's estimate). */
function sourceChip(source: ReplySource): { readonly label: string; readonly tip: string } {
  const tip = `${sourceShares(source)} These rows rank apart from the guide's.`;
  if (source.from === 'lichess') {
    return {
      label: `lichess ${bandRatings(source.band)}`,
      tip: `${tip} Where too few games reach a position, ${sourceChip(estimateSource(source)).label} estimates them.`,
    };
  }
  if (source.from === 'person') {
    return {
      label: source.speed ? `${source.name} · ${source.speed}` : source.name,
      tip: `${tip} Where they have no game, ${sourceChip(estimateSource(source)).label} estimates what they play.`,
    };
  }
  return {
    label: `Maia ${source.rating}`,
    tip: `${tip} Sign in with lichess to count real games.`,
  };
}

/** Whose games the list counts, in words: `players`, or the `person`'s first. */
const countedPlayers = (players: string | undefined, person: NamedPerson | undefined) =>
  person === undefined
    ? players
    : [`${person.name}, by their own ${gameNoun(person)}s`, players]
        .filter(Boolean)
        .join(' and, where they have none, ');

/** What the list ranks, against `players` where counted; each meter's column says what it shows (`COLUMNS`). */
const listTip = (players: string | undefined) =>
  `The traps the guide sets for the opponent that the board can still reach${
    players ? `, against ${players}` : ''
  }, best first by set up \u00d7 trapped \u00d7 gain. Multiply the three percents and divide by 1,000 for about the wins knowing each adds per 1,000 games (a draw counts half). Those not measured yet come last, by how often your games set them up. Tap one to open its lines, or to play up to it where it has none.`;

/**
 * An icon over each meter's column (`COLUMNS`), its tooltip saying what the
 * column shows. It sits on the heading's line where both fit, so it adds no
 * line of its own; else it wraps to the next, still ending where a row does.
 * One piece, so the bookmark's room never wraps apart from the icons.
 */
function ColumnHeads({ styles }: { readonly styles: Styles }) {
  return (
    <View style={[STATIC.line, STATIC.pushEnd]}>
      {/* With a row's side padding, so the icons sit where its meters do; never shrunk, as a row's meters aren't. */}
      <View style={[styles.frame, metersRow]}>
        {COLUMNS.map(({ meter, icon, tip }) => (
          <Tip key={meter} tip={tip} style={styles.column} focusable>
            <InfoMark name={icon} size={HEADING_INFO_SIZE} />
          </Tip>
        ))}
      </View>
      <View style={styles.bookmarkRoom} />
    </View>
  );
}

/** No rows, the same each render. */
const NONE: readonly LessonRow[] = [];

/** Whether a row's line leaves the person's games at a position only one of them was in. */
const leftOnce = (left: OpportunityRow['left']) => left?.games === 1;

/** What pressing a row that opens a guide does, for screen readers. */
const OPENS_GUIDE = 'Opens its lines';

/**
 * What every row shares: its density's styles, the set-up previewed, and
 * what pressing or pointing at a row or its bookmark does.
 */
type RowActions = Pick<
  Props,
  'density' | 'previewed' | 'walk' | 'onOpen' | 'onGuide' | 'onPreview' | 'onPreviewEnd'
> &
  Pick<SavedProps, 'onUnsave'> &
  Pick<FinderProps, 'onSave'> & {
    readonly styles: Styles;
  };

/**
 * A row: its name beside its meters, over its moves on the row's whole width,
 * since they are longer than most names. Pressing it opens its opportunity
 * (`OpenOpportunity`), or its guide. A mouse moving on it, a finger holding it
 * or keyboard focus previews its set-up on the board
 * (`OpportunityRow.setup`): the board walks there from its own position, the
 * caption's moves lighting up with it (`routeWalk.ts`), until the mouse or focus leaves the list or the finger
 * lifts; a hold plays nothing. A set-up that changes while previewed is
 * previewed anew. A saved or found set-up's bookmark, beside it, forgets or
 * saves it; every row keeps the bookmark's room, so the meters line up down
 * the list. An opportunity the person played against never plays into is dimmed,
 * like a move they never play in the candidate list, unless only one game says
 * so (`leftOnce`).
 */
function Row({
  row,
  actions: {
    styles,
    density,
    previewed,
    walk,
    onOpen,
    onGuide,
    onPreview,
    onPreviewEnd,
    onSave,
    onUnsave,
  },
  indented,
}: {
  readonly row: OpportunityRow;
  readonly actions: RowActions;
  /** A set-up further down the row above's tree, set in under it. */
  readonly indented?: boolean;
}) {
  const { color } = useTheme().theme.semantic;
  const { key, move, name, leadIn, meters, mistake, left, doubt } = row;
  const { mark, setup, outline, way, own, press } = row;
  const { mates } = setup;
  const bookmark =
    own &&
    (own.from === 'saved' ? forgetAction(() => onUnsave(setup.at)) : saveAction(onSave, own.setup));
  const pointed = previewed !== undefined && sameOpportunity(previewed, setup);
  // Apart from the caption, so that a step of the walk redraws the pointed row's alone. Nothing walks without a route.
  const walked = pointed && setup.route?.length ? walk : undefined;
  const preview = () => onPreview(setup);
  const previewPress = usePreviewPress(preview, onPreviewEnd, pointed);
  // The finder sharpens its rows in place as it searches (a row's likeliest
  // mistake can change), so a row pointed at under its old set-up previews its
  // new one, or a still mouse would leave a stale one up. The rows do it, not
  // the screen, since only the list builds them (from the lesson, the saved
  // set-ups and the finder), so the screen holds a copy.
  const before = useRef(setup);
  const follow = useEffectEvent(() => {
    // Mounting is no change: the row's own set-up already shows, if pointed.
    if (before.current !== setup && previewed && sameOpportunity(previewed, before.current))
      preview();
    before.current = setup;
  });
  const drawn = opportunityKey(setup);
  useEffect(() => follow(), [drawn]);
  const caption = name ? move : leadIn;
  const [hinted, hintText] = useSpokenHint(press.opens === 'guide' ? OPENS_GUIDE : press.hint);
  return (
    <View style={STATIC.line}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          name,
          move,
          way && way.length > 1 && spokenWay(way),
          outline ? spokenCause(outline) : leadIn,
          ...spokenMeters(meters),
          mistake?.ofGames !== undefined && `mistake played in ${spokenPlayed(mistake)}`,
          // A move played once says so with its count (`spokenPlayed`).
          doubt && !countsOnce(mistake, outline) && DOUBT_TIPS[doubt],
          mates && 'punished with mate',
          mark && SPOKEN_MARKS[mark],
        ]
          .filter(Boolean)
          .join(', ')}
        {...hinted}
        onPress={() =>
          press.opens === 'guide' ? onGuide(setup.at, press.from) : onOpen(press.line, key)
        }
        {...previewPress}
        style={({ pressed }) => [
          styles.frame,
          styles.row,
          STATIC.press,
          indented && styles.indented,
          (pointed || pressed) && { backgroundColor: color.tones.neutral.subtle },
        ]}
      >
        <View style={STATIC.words}>
          <View style={STATIC.nameLine} aria-hidden>
            {/* The mark beside the name, never cut off with it. */}
            <View style={STATIC.title}>
              {/* A name of a few words wraps rather than cut off beside the meters. */}
              <Text
                role="body"
                numberOfLines={2}
                tone={left && !leftOnce(left) ? 'secondary' : undefined}
                style={STATIC.shrink}
              >
                {name ?? <Notation>{move}</Notation>}
              </Text>
              {/* A guided row's caption marks its mate. */}
              {mates && !outline ? (
                <Text role="body" tone="danger">
                  {` ${MATE_MARK}`}
                </Text>
              ) : null}
            </View>
            <Meters {...meters} meter={styles.meter} />
          </View>
          <View style={STATIC.moves} aria-hidden>
            {/* Here, not beside the name, which has the least room to spare. */}
            {mark ? <MarkSlot mark={mark} /> : null}
            <View style={STATIC.shrink}>
              {outline ? (
                <GuideCaption
                  guide={outline}
                  way={way}
                  walk={walked}
                  compact={density === 'compact'}
                />
              ) : way ? (
                <Text role="caption" tone="secondary" style={STATIC.mono}>
                  <RouteWay way={way} walk={walked} />
                  {/* A mistake's row, whose set-up is the position before it. */}
                  {name && key !== setup.at ? (
                    <>
                      {' · '}
                      <Notation>{move}</Notation>
                    </>
                  ) : null}
                </Text>
              ) : caption ? (
                <Text role="caption" tone="secondary" style={STATIC.mono} numberOfLines={1}>
                  <Notation>{caption}</Notation>
                </Text>
              ) : null}
            </View>
            {doubt ? <DoubtMark tip={DOUBT_TIPS[doubt]} /> : null}
          </View>
        </View>
      </Pressable>
      {hintText}
      <View style={styles.bookmark}>{bookmark ? <Bookmark action={bookmark} /> : null}</View>
    </View>
  );
}

/**
 * After a set-up's row and the set-ups under it, how many more its tree
 * holds: pressing it opens the set-up's guide, where they show.
 */
function FurtherRow({
  row,
  actions: { styles, onGuide },
}: {
  readonly row: LessonRow;
  readonly actions: RowActions;
}) {
  const { color } = useTheme().theme.semantic;
  const words = `${plural(row.further, 'set-up')} further down`;
  const [hinted, hintText] = useSpokenHint(OPENS_GUIDE);
  return (
    <View style={STATIC.line}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={words}
        {...hinted}
        onPress={() => onGuide(row.key)}
        style={({ pressed, hovered }) => [
          styles.frame,
          styles.row,
          STATIC.press,
          styles.indented,
          (pressed || hovered) && { backgroundColor: color.tones.neutral.subtle },
        ]}
      >
        <Icon name="chevron-forward" size={14} color={color.textSecondary} />
        <Text role="caption" tone="secondary">
          {words}
        </Text>
      </Pressable>
      {hintText}
      <View style={styles.bookmark} />
    </View>
  );
}

/** A row's bookmark: a small icon button named by its tooltip. */
function Bookmark({ action: { icon, tip, onPress } }: { readonly action: IconAction }) {
  return (
    <Tip tip={tip}>
      <Button
        size="sm"
        variant="ghost"
        onPress={onPress}
        accessibilityLabel={tip}
        style={STATIC.bookmarkButton}
      >
        <Icon name={icon} size={17} />
      </Button>
    </Tip>
  );
}

const STATIC = StyleSheet.create({
  // As wide as its words, so its tip opens over them alone.
  heading: { alignSelf: 'flex-start' },
  // The column heads take a line of their own where the panel is too narrow for both.
  headWrap: { flexWrap: 'wrap' },
  finderHead: { paddingTop: 10, paddingBottom: 2 },
  grow: { flexGrow: 1 },
  // To the line's end, as a row's meters are: by a margin, not grown, since Android's Yoga
  // sizes a growing piece to the whole line before wrapping it, past the screen's edge.
  pushEnd: { marginLeft: 'auto' },
  shrink: { flexShrink: 1 },
  compact: { gap: 4 },
  empty: { paddingVertical: 8 },
  placeholder: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 24,
  },
  placeholderText: { textAlign: 'center', maxWidth: 260 },
  // A wide panel's list takes the height it is given, its card shrinking to fit it.
  fill: { flexShrink: 1, minHeight: 0 },
  card: { overflow: 'hidden', flexShrink: 1, minHeight: 0 },
  scroll: { flexShrink: 1 },
  // The foot's padding is the fade's (`FadingScroll`).
  cardRows: { paddingTop: 4 },
  words: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: 1 },
  moves: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flexGrow: 1, flexShrink: 1, flexBasis: 0, flexDirection: 'row', alignItems: 'center' },
  mono: { fontFamily: fonts.mono },
  line: { flexDirection: 'row', alignItems: 'center' },
  press: { flexGrow: 1, flexShrink: 1 },
  // Grown in layout, not by hitSlop, which can't reach past the row on Android (touch.ts).
  bookmarkButton: { minWidth: touchTarget, minHeight: touchTarget },
});

/** Each meter's width: its widest label on one line, such as a gain of "+7.0%", and the rest is the name's. */
const METER_WIDTH = 40;

/** The room a row keeps for its bookmark under a mouse; a finger's is `touchTarget` square. */
const BOOKMARK_WIDTH = 34;

/** The card's border: every Silk `Surface` draws 1px, which the rows sit inside of and the heading's line doesn't. */
const CARD_BORDER = 1;

/**
 * A density's sizes: `row` is a row's own height or padding over the frame
 * (a phone's rows are 44 tall under a mouse; under a finger the bookmark's
 * room makes them `touchTarget` tall).
 * `inset` is the rows' side padding, and `bookmarkInset` keeps the bookmark
 * off the card's edge, which `edge` (the card's border, if any) draws.
 */
function densityStyles(
  row: ViewStyle,
  { inset, bookmarkInset, edge }: { inset: number; bookmarkInset: number; edge: number },
) {
  const bookmarkWidth = { width: BOOKMARK_WIDTH, minWidth: touchTarget };
  return StyleSheet.create({
    // A row's line across, which the column heads share; `row` sizes it down.
    frame: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: inset },
    row: { outlineOffset: -2, ...row },
    // A set-up further down the row above's tree.
    indented: { paddingLeft: inset + 24 },
    meter: { width: METER_WIDTH, gap: 3 },
    finder: { paddingHorizontal: inset },
    // Even where empty, so every row keeps the same room and height as one with a bookmark.
    bookmark: { ...bookmarkWidth, minHeight: touchTarget, marginRight: bookmarkInset },
    // The bookmark's room after the column heads (`ColumnHeads`), which sit outside the card.
    bookmarkRoom: { ...bookmarkWidth, marginRight: bookmarkInset + edge },
    // Flush left, as its numbers and bars are.
    column: { width: METER_WIDTH, alignItems: 'flex-start' },
  });
}
type Styles = ReturnType<typeof densityStyles>;

// A phone's rows run to the page's edge; a card's keep inside it.
const COMPACT = densityStyles({ minHeight: 44 }, { inset: 0, bookmarkInset: 0, edge: 0 });
const COMFORTABLE = densityStyles(
  { paddingVertical: 8 },
  { inset: 14, bookmarkInset: 6, edge: CARD_BORDER },
);
