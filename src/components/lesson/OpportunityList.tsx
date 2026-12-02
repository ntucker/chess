import Ionicons from '@expo/vector-icons/Ionicons';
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

import { hovers, keyboardFocused } from '@/board/pointer';
import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { type IconAction, IconActions } from '@/components/IconActions';
import { Notation } from '@/components/Notation';
import { HEADING_INFO_SIZE, HeadingTip, InfoMark, Tip } from '@/components/Tip';
import { lastPosition, lastStep, lineText, numberedMove, opposite } from '@/game/replay';
import { bandRatings, type Lesson, type PositionKey, type Uci } from '@/lesson/lesson';
import { opportunityMarks } from '@/lesson/marks';
import { markId } from '@/lesson/mistakes';
import {
  guideCues,
  lessonOpportunities,
  type MistakeOpportunity,
  type SetupOpportunity,
} from '@/lesson/opportunities';
import {
  nestedSetups,
  type OpportunityGuide as Guide,
  opportunityGuide,
} from '@/lesson/opportunityGuide';
import { sameSetup, setupKey } from '@/lesson/peek';
import type { SetupPreview } from '@/lesson/view';
import { RATING_BANDS } from '@/lichess/explorer';
import { bySource, cueOf, type SavedFind } from '@/opportunity/saved';
import type { Find } from '@/opportunity/finder';
import type { Setup } from '@/opportunity/setups';
import type { SetupRun } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import type { Mark, MarkedPositions } from '@/progress/progress';
import { type Density, FadingScroll } from '@/theme/Narrow';
import { fonts } from '@/theme/theme';
import { touchTarget } from '@/theme/touch';

import { GuideCause, OpportunityGuide, spokenCause } from './OpportunityGuide';
import { COLUMNS, MATE_MARK, Meters, metersRow, spokenMeters } from './OpportunityMeters';
import { PointingArea } from './PointingArea';
import { MARK_SIZE, ProgressMark, SPOKEN_MARKS } from './ProgressMark';

interface Props {
  readonly lesson: Lesson;
  /** The opponent's rating band (`opponentBand`), which ranks the rows. */
  readonly band: number | undefined;
  /** The board's moves from the lesson's start: the rows are the mistakes still ahead, reached from there. */
  readonly line: readonly Uci[];
  /** The lesson's progress, for each row's mark. */
  readonly progress: MarkedPositions;
  /** Whose games the counts are (`bandPlayers`), for the heading's tooltip. */
  readonly players: string | undefined;
  /** The learner picks a row: the game opens it. */
  readonly onOpen: OpenOpportunity;
  /** The opportunity the address opened (`opportunity`), shown in the list's place where it is a set-up the lesson guides. */
  readonly opened?: OpenedOpportunity;
  /** The set-up the board previews, whose row shows as pointed at. */
  readonly previewed?: SetupPreview;
  /** The learner hovers, holds or focuses a row: the board previews its set-up. */
  readonly onPreview: (setup: SetupPreview) => void;
  /**
   * The mouse or focus leaves the list (`PointingArea`), or the finger
   * holding a row lifts: the preview ends. Moving between rows keeps one up.
   */
  readonly onPreviewEnd: () => void;
  /** The finds the learner saved on this lesson, which follow the lesson's own. */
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
 * Opens a row's opportunity, `opportunity` (`ListRow.next`): the game plays
 * `line` (`ListRow.plays`), as a history entry of its own (`opportunityHref`).
 * `inPlace`: a set-up the lesson guides, whose guide takes the list's place
 * while the game stays where it is.
 */
export type OpenOpportunity = (
  line: readonly Uci[],
  opportunity: PositionKey,
  inPlace: boolean,
) => void;

/** The opportunity the address opened, and what its guide does (`OpportunityGuide`). */
export interface OpenedOpportunity {
  /** The set-up's position key. */
  readonly key: PositionKey;
  /** The lesson the guide reads: the file's, with the learner's saved finds written in, counts kept. */
  readonly lesson: Lesson;
  /** The position the board shows. */
  readonly here: PositionKey;
  /** Takes the game to the guide's row `path` from the set-up, `into` the moves from the start to it. */
  readonly onJump: (into: readonly Uci[], path: readonly Uci[]) => void;
  /** Back to the list as it was left. */
  readonly onBack: () => void;
}

/** The learner's saved finds, and forgetting one. */
export interface SavedProps {
  readonly finds: readonly SavedFind[];
  /** Forgets the saved find at `cue` (`cueOf`). */
  readonly onUnsave: (cue: PositionKey) => void;
}

/** The finder's part of the list. */
export interface FinderProps {
  readonly run: SetupRun;
  /**
   * Where it runs from: nowhere yet on this lesson, the position the board
   * shows, or another one (its set-ups are from there).
   */
  readonly from: 'none' | 'here' | 'elsewhere';
  /** Where its replies come from (`FinderAsk.source`), named on its source chip. */
  readonly source: ReplySource;
  /** Runs the finder from the position the board shows. */
  readonly onFind: () => void;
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
 * multiplies them, and the two parts rank apart. A row's progress mark leads
 * it, as its move's row has it in the candidate list. Hovering, holding or
 * focusing a row previews its set-up on the board (`SetupPreview`); pressing
 * it opens it (`onOpen`), and Back returns to the game before. After them,
 * the set-up estimate's (`FinderPart`): run from the board's position, its
 * set-ups join nearest first and sharpen as Stockfish searches, ranked
 * apart, since their numbers are estimates.
 */
export function OpportunityList({
  lesson,
  band,
  line,
  progress,
  players,
  onOpen,
  opened,
  previewed,
  onPreview,
  onPreviewEnd,
  saved,
  finder,
  density,
}: Props) {
  // Worked out after the screen shows, and again after a change of lesson,
  // band, the board's position or progress, since a big lesson's walk takes a moment.
  const asked = useMemo(() => ({ lesson, band, line, progress }), [lesson, band, line, progress]);
  const shown = useDeferredValue<typeof asked | undefined>(asked, undefined);
  const labelled = useLabelled();
  const compact = density === 'compact';
  const styles = compact ? COMPACT : COMFORTABLE;
  // What every row does when pressed or pointed at.
  const actions: RowActions = { styles, previewed, onOpen, onPreview, onPreviewEnd };
  // Each row reads its mistake's line: once per list, not per preview.
  const rows = useMemo(() => {
    if (!shown) return NONE;
    const ranked = lessonOpportunities(shown.lesson, shown.band, shown.line);
    const marks = opportunityMarks(shown.lesson, shown.progress, ranked);
    const setups = ranked.setups.map((row, i) =>
      measuredRow(
        row,
        marks.setups[i],
        shown.line,
        opportunityGuide(shown.lesson, row.key, shown.band),
      ),
    );
    // The measured set-ups lead, then the mistakes no set-up holds, each part ranked apart.
    return [
      ...nestRows(setups),
      ...ranked.mistakes.map((row, i) => lessonRow(row, marks.mistakes[i])),
    ];
  }, [shown]);
  // The opportunity the address opened, as its guide, where the lesson guides it.
  const guide = useMemo(
    () => opened && opportunityGuide(opened.lesson, opened.key, band),
    [opened, band],
  );
  const savedCues = useMemo(() => new Set(saved.finds.map(cueOf)), [saved.finds]);
  // A lesson that marks none of the opponent's mistakes lists the saved and the finder's alone.
  const list = rows.map((row) => (
    <Fragment key={markId(row.setup.at, row.setup.mistake)}>
      <Row
        row={row}
        actions={actions}
        // A find saved before the lesson marked it too: the lesson's row lists it, and forgets it.
        bookmark={unsaveFirst(row.cues ?? [], savedCues, saved.onUnsave)}
      />
      {row.nested?.map((child) => (
        <Row
          key={child.next}
          row={child}
          actions={actions}
          bookmark={unsaveFirst(child.cues ?? [], savedCues, saved.onUnsave)}
          indented
        />
      ))}
      {row.further ? <FurtherRow row={row} actions={actions} /> : null}
    </Fragment>
  ));
  // Every cue the lesson lists from its start, so a find on one the board has passed stays off the finder's and saved parts.
  const listed = shown ? guideCues(shown.lesson) : NO_CUES;
  const found = (
    <>
      <SavedPart saved={saved} listed={listed} actions={actions} />
      <FinderPart finder={finder} actions={actions} />
    </>
  );
  // The column heads show only where some row does, so a saved find a lesson's row lists doesn't count.
  const anyRow =
    rows.length > 0 ||
    [...savedCues].some((cue) => !listed.has(cue)) ||
    finder.run.setups.length > 0;
  if (opened && guide) {
    return (
      <OpportunityGuide
        guide={guide}
        opponent={opposite(lesson.side)}
        meters={metersOf(rows, guide.key)}
        here={opened.here}
        onJump={(path) => opened.onJump(guide.line, path)}
        onBack={opened.onBack}
        density={density}
      />
    );
  }
  return (
    <PointingArea onLeave={onPreviewEnd}>
      <Stack style={compact ? STATIC.compact : labelled}>
        <View style={[STATIC.line, STATIC.headWrap]}>
          <HeadingTip tip={listTip(players)} style={STATIC.heading}>
            <Eyebrow>Opportunities</Eyebrow>
          </HeadingTip>
          {anyRow ? <ColumnHeads styles={styles} /> : null}
        </View>
        {compact ? (
          <View>
            {list}
            {found}
          </View>
        ) : (
          <Surface elevation="sunken" border="subtle" radius="md" style={STATIC.card}>
            {/* Capped, so a long list scrolls in its card and leaves the scoresheet in view. */}
            <FadingScroll style={STATIC.scroll} contentStyle={STATIC.cardRows}>
              {list}
              {found}
            </FadingScroll>
          </Surface>
        )}
      </Stack>
    </PointingArea>
  );
}

/**
 * The saved finds the lesson doesn't list (`listed`), one group per source
 * (`bySource`) under its own heading and source chip, so no score ranks
 * beside another source's. Each row's bookmark forgets it.
 */
function SavedPart({
  saved: { finds, onUnsave },
  listed,
  actions,
}: {
  readonly saved: SavedProps;
  readonly listed: ReadonlySet<PositionKey>;
  readonly actions: RowActions;
}) {
  // Each row replays its line: once per change of the saved finds, not per render.
  const groups = useMemo(
    () =>
      bySource(finds)
        .map(({ source, finds: group }) => ({
          source,
          rows: group.map(findRow).filter(({ next }) => !listed.has(next)),
        }))
        .filter(({ rows }) => rows.length),
    [finds, listed],
  );
  return groups.map(({ source, rows }) => (
    <View key={sourceChip(source).label}>
      <Inline gap="2" align="center" style={[actions.styles.finder, STATIC.finderHead]}>
        <HeadingTip tip={SAVED_TIP}>
          <Eyebrow>Saved</Eyebrow>
        </HeadingTip>
        <SourceChip source={source} />
      </Inline>
      {rows.map((row) => (
        <Row
          key={row.next}
          row={row}
          actions={actions}
          bookmark={unsaveAction(row.next, onUnsave)}
        />
      ))}
    </View>
  ));
}

const SAVED_TIP =
  'Finds you saved, kept on this device. The lesson plays each one like its own: your cue, then the payoff.';

/**
 * The set-up estimate's part of the list: its heading, source chip and
 * button (`finderAction`), then its set-ups best first. Saving one waits
 * until saved finds can hold set-ups, so its rows keep the bookmark's room
 * empty. A spinner shows while it runs.
 */
function FinderPart({
  finder: { run, from, source, onFind },
  actions,
}: {
  readonly finder: FinderProps;
  readonly actions: RowActions;
}) {
  const { styles } = actions;
  // Each row replays its line: once per run's answer, not per render.
  const rows = useMemo(
    () => run.setups.map((setup) => setupRow(run.line, setup)),
    [run.line, run.setups],
  );
  // Done where it runs from: it found nothing, or an answer failed (the button retries).
  const done = from === 'here' && !run.running;
  const note = !done
    ? undefined
    : run.retry
      ? 'The search stopped short: an engine failed.'
      : rows.length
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
      {/* Each set-up is entered into its own position (the estimate keeps one per position), so `next` keys its row. */}
      {rows.map((row) => (
        <Row key={row.next} row={row} actions={actions} />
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
function finderAction(from: FinderProps['from'], run: SetupRun, onFind: () => void): IconAction {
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
  "Looks for set-ups from the board's position, on this device: moves of yours after which players at this level often go wrong. Each is estimated from Stockfish's quick look at the replies players are likely to make, nearest first.";

/** Forgetting the first of `cues` the learner saved a find on, where any. */
function unsaveFirst(
  cues: readonly PositionKey[],
  saved: ReadonlySet<PositionKey>,
  onUnsave: (cue: PositionKey) => void,
): IconAction | undefined {
  const cue = cues.find((next) => saved.has(next));
  return cue === undefined ? undefined : unsaveAction(cue, onUnsave);
}

/** A row's bookmark that forgets the saved find at `cue`. */
const unsaveAction = (cue: PositionKey, onUnsave: (cue: PositionKey) => void): IconAction => ({
  icon: 'bookmark',
  tip: 'Remove from saved',
  onPress: () => onUnsave(cue),
});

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
function sourceChip(source: ReplySource) {
  if (source.from === 'lichess') {
    const rated = bandRatings(RATING_BANDS, RATING_BANDS.indexOf(source.band));
    return {
      label: `lichess ${rated}`,
      tip: `Counted: how often lichess players rated ${rated} play each move, from lichess's opening explorer with your account. These rows rank apart from the guide's.`,
    };
  }
  return {
    label: `Maia ${source.rating}`,
    tip: `Estimates: how often players rated about ${source.rating} play each move is Maia ${source.rating}'s guess, not counted games, so these rows rank apart from the guide's. Sign in with lichess to count real games.`,
  };
}

/** What the list ranks, against `players` where counted; each meter's column says what it shows (`COLUMNS`). */
const listTip = (players: string | undefined) =>
  `The traps the guide sets for the opponent that the board can still reach${
    players ? `, against ${players}` : ''
  }, best first by set up \u00d7 trapped \u00d7 gain. Multiply the three percents and divide by 1,000 for about the wins knowing each adds per 1,000 games (a draw counts half). Those not measured yet come last, by how often your games set them up. Tap one to play up to it.`;

/**
 * An icon over each meter's column (`COLUMNS`), its tooltip saying what the
 * column shows. It sits on the heading's line where both fit, so it adds no
 * line of its own; else it wraps to the next, still ending where a row does.
 * One piece, so the bookmark's room never wraps apart from the icons.
 */
function ColumnHeads({ styles }: { readonly styles: Styles }) {
  return (
    <View style={[STATIC.line, STATIC.grow]}>
      {/* In a row's frame, so the icons sit where its meters do; never shrunk, as a row's meters aren't. */}
      <View style={[styles.frame, STATIC.grow]}>
        <View style={STATIC.grow} />
        <View style={metersRow}>
          {COLUMNS.map(({ meter, icon, tip }) => (
            <Tip key={meter} tip={tip} style={styles.column} focusable>
              <InfoMark name={icon} size={HEADING_INFO_SIZE} />
            </Tip>
          ))}
        </View>
      </View>
      <View style={styles.bookmarkRoom} />
    </View>
  );
}

/** No rows, the same each render. */
const NONE: readonly ListRow[] = [];

/** No lesson shown yet: no cues to leave out. */
const NO_CUES: ReadonlySet<PositionKey> = new Set();

/** What a row shows, from the lesson's set-up (`measuredRow`) or mistake (`lessonRow`), or a find (`setupRow`, `findRow`). */
interface ListRow {
  /** The moves from the start through the move the row names. */
  readonly line: readonly Uci[];
  /** What a press plays: `line`, or for a set-up, up to the learner's entering move. */
  readonly plays: readonly Uci[];
  /** The row's key, which opening it names: a set-up row's set-up, else the position its mistake leads to (since lines transpose). */
  readonly next: PositionKey;
  /** A lesson row's cues (the positions its mistakes lead to), which a saved find of the same mistake shares. */
  readonly cues?: readonly PositionKey[];
  /** What hovering or holding the row shows on the board. */
  readonly setup: SetupPreview;
  /** The mistake as the scoresheet names it. */
  readonly san: string;
  readonly name?: string;
  readonly reach?: number;
  readonly share?: number;
  /** What knowing the punishment adds to the expected score at the cue, where measured. */
  readonly gain?: number;
  readonly mark?: Mark;
  /** What a press plays, for screen readers. */
  readonly hint: string;
  /** A set-up the lesson guides: its guide, whose line the row reads as cause and effect, opens in the list's place. */
  readonly guide?: Guide;
  /** The listed set-ups further down its guide's tree, indented under it (`nestRows`). */
  readonly nested?: readonly ListRow[];
  /** How many set-ups further down its tree aren't rows of their own under it. */
  readonly further?: number;
}

/**
 * A measured set-up as a row: a press plays up to the learner's entering
 * move, for the learner to play it (Definition), and a preview shows its
 * likeliest cue. Set up is its reach, Trapped the share of its lines that end
 * above the baseline, Gain what each of those pays. Its name is its
 * likeliest named cue's.
 */
function measuredRow(
  { key, san, line, cues, reach, trapped, gain }: SetupOpportunity,
  mark: Mark | undefined,
  board: readonly Uci[],
  guide: Guide | undefined,
): ListRow {
  const [likeliest] = cues;
  return {
    line,
    // Its guide opens in place, the game where it is; without one, up to the entering move.
    plays: guide ? board : line.slice(0, -1),
    guide,
    next: key,
    cues: cues.map(({ next }) => next),
    setup: {
      kind: 'setup',
      at: key,
      mistake: likeliest.move.uci,
      reply: likeliest.reply,
      mates: likeliest.mates,
    },
    san,
    name: cues.find(({ move }) => move.mistake?.name)?.move.mistake?.name,
    reach,
    share: trapped,
    gain,
    mark,
    hint: guide ? 'Opens its lines' : 'Plays the line up to your set-up move',
  };
}

/**
 * `rows`, the set-ups ranked best first, with each one further down a
 * higher row's guide (`nestedSetups`) moved under it, indented; the rest of
 * that tree's set-ups only counted (`ListRow.further`).
 */
function nestRows(rows: readonly ListRow[]): ListRow[] {
  const byKey = new Map(rows.map((row) => [row.next, row]));
  const placed = new Set<PositionKey>();
  const top: ListRow[] = [];
  for (const row of rows) {
    if (placed.has(row.next)) continue;
    placed.add(row.next);
    const below = row.guide ? nestedSetups(row.guide) : [];
    const nested = below.flatMap(({ next }) => {
      const child = byKey.get(next);
      if (!child || placed.has(next)) return [];
      placed.add(next);
      return [child];
    });
    top.push({ ...row, nested, further: below.length - nested.length });
  }
  return top;
}

/** The meters of the row for the set-up at `key`, top or nested, where the list has one. */
function metersOf(rows: readonly ListRow[], key: PositionKey) {
  const row = rows
    .flatMap((each) => [each, ...(each.nested ?? [])])
    .find(({ next }) => next === key);
  return { reach: row?.reach, share: row?.share, gain: row?.gain };
}

const lessonRow = (
  { key, move, san, line, next, reply, reach, share, mates, gain }: MistakeOpportunity,
  mark: Mark | undefined,
): ListRow => ({
  line,
  plays: line,
  next,
  cues: [next],
  setup: { kind: 'setup', at: key, mistake: move.uci, reply, mates },
  san,
  name: move.mistake?.name,
  reach,
  share,
  gain,
  mark,
  hint: 'Plays the line up to your cue',
});

/**
 * A set-up as a row, its line from the lesson's start through `from` (where
 * the estimate runs from) to the learner's entering move: a press plays up
 * to that move, for the learner to play it (Definition). Its meters are the
 * estimate's: Set up its reach, Trapped the share of replies that are
 * mistakes, Gain what each of those pays.
 */
function setupRow(from: readonly Uci[], { line, mistakes, reach, trapped, gain }: Setup): ListRow {
  const through = [...from, ...line];
  const { key, move } = lastStep(through);
  return {
    line: through,
    plays: through.slice(0, -1),
    next: key,
    // The likeliest mistake; the estimate plays no punishment, so it knows no reply or mate.
    setup: { kind: 'setup', at: key, mistake: mistakes[0].uci, mates: false },
    san: move!.san,
    reach,
    share: trapped,
    gain,
    hint: 'Plays the line up to your set-up move',
  };
}

/** A find as a row: its line through the mistake, and whether its punishment mates where Act III ends. */
function findRow({
  line,
  mistake,
  replies,
  payoff,
  reach,
  share,
  gain,
}: Pick<Find, 'line' | 'mistake' | 'replies' | 'payoff' | 'reach' | 'share' | 'gain'>): ListRow {
  const through = [...line, mistake];
  const { key, move } = lastStep(through);
  const mates = lastPosition([...through, replies[0], ...payoff]).result?.reason === 'checkmate';
  return {
    line: through,
    plays: through,
    next: key,
    setup: { kind: 'setup', at: lastStep(line).key, mistake, reply: replies[0], mates },
    san: move!.san,
    reach,
    share,
    gain,
    hint: 'Plays the line through the mistake',
  };
}

/**
 * What every row shares: its density's styles, the set-up previewed, and
 * what pressing or pointing at a row does.
 */
type RowActions = Pick<Props, 'previewed' | 'onOpen' | 'onPreview' | 'onPreviewEnd'> & {
  readonly styles: Styles;
};

/**
 * A row: pressing it opens its opportunity (`OpenOpportunity`). A mouse moving on it,
 * a finger holding it or keyboard focus previews its set-up on the board
 * (`ListRow.setup`), until the mouse or focus leaves the list or the finger
 * lifts; a hold plays nothing. A set-up that changes while previewed is
 * previewed anew. A saved find's bookmark, beside it, forgets it; every row
 * keeps the bookmark's room, so the meters line up down the list.
 */
function Row({
  row,
  actions: { styles, previewed, onOpen, onPreview, onPreviewEnd },
  bookmark,
  indented,
}: {
  readonly row: ListRow;
  readonly actions: RowActions;
  readonly bookmark?: IconAction;
  /** A set-up further down the row above's tree, set in under it. */
  readonly indented?: boolean;
}) {
  const { color } = useTheme().theme.semantic;
  const { san, line, name, reach, share, gain, mark, setup, guide } = row;
  const { mates } = setup;
  const pointed = previewed !== undefined && sameSetup(previewed, setup);
  const preview = () => onPreview(setup);
  // A hold's preview lasts until its finger lifts.
  const held = useRef(false);
  // The row's preview goes with it, or a still mouse would leave a stale one
  // up. The finder sharpens its rows in place as it searches (a row's
  // likeliest mistake can change), so a row pointed at under its old set-up
  // previews its new one; and a row that leaves the list ends its preview.
  // The rows do it, not the screen, since only the list builds them (from the
  // lesson, the saved finds and the finder), so the screen holds a copy.
  const before = useRef(setup);
  const follow = useEffectEvent(() => {
    // Mounting is no change: the row's own set-up already shows, if pointed.
    if (before.current !== setup && previewed && sameSetup(previewed, before.current)) preview();
    before.current = setup;
  });
  const drawn = setupKey(setup);
  useEffect(() => follow(), [drawn]);
  const gone = useEffectEvent(() => {
    if (pointed) onPreviewEnd();
  });
  useEffect(() => () => gone(), []);
  const mistake = numberedMove(san, line.length);
  // Without a name, the two moves before it tell apart one mistake played after several.
  const caption = name ? mistake : leadIn(line);
  return (
    <View style={STATIC.line}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          name ?? mistake,
          guide ? spokenCause(guide) : caption,
          ...spokenMeters({ reach, share, gain }),
          mates && 'punished with mate',
          mark && SPOKEN_MARKS[mark],
        ]
          .filter(Boolean)
          .join(', ')}
        accessibilityHint={row.hint}
        onPress={() => onOpen(row.plays, row.next, !!guide)}
        // A hold previews, and the finger lifting (which then plays nothing) ends it.
        onLongPress={() => {
          // A mouse already previews the row it rests on, and keeps it on release.
          if (pointed) return;
          held.current = true;
          preview();
        }}
        onPressOut={() => {
          if (held.current) onPreviewEnd();
          held.current = false;
        }}
        // A move, not an enter, as a candidate row's: a row that comes under
        // a still mouse previews nothing until the mouse moves (a row already
        // pointed at keeps previewing as its set-up sharpens).
        onPointerMove={({ nativeEvent }) => {
          if (hovers(nativeEvent.pointerType)) preview();
        }}
        onFocus={(event) => {
          if (keyboardFocused(event)) preview();
        }}
        style={({ pressed }) => [
          styles.frame,
          styles.row,
          STATIC.press,
          indented && STATIC.indented,
          (pointed || pressed) && { backgroundColor: color.tones.neutral.subtle },
        ]}
      >
        <View style={STATIC.mark}>{mark ? <ProgressMark mark={mark} /> : null}</View>
        <View style={STATIC.title} aria-hidden>
          {/* The mark beside the name, never cut off with it. */}
          <View style={STATIC.line}>
            <Text role="body" numberOfLines={1} style={STATIC.shrink}>
              {name ?? <Notation>{mistake}</Notation>}
            </Text>
            {mates ? (
              <Text role="body" tone="danger">
                {` ${MATE_MARK}`}
              </Text>
            ) : null}
          </View>
          {guide ? (
            <GuideCause guide={guide} />
          ) : caption ? (
            <Text role="caption" tone="secondary" style={STATIC.mono} numberOfLines={1}>
              <Notation>{caption}</Notation>
            </Text>
          ) : null}
        </View>
        <Meters reach={reach} share={share} gain={gain} meter={styles.meter} />
      </Pressable>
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
  actions: { styles, onOpen },
}: {
  readonly row: ListRow;
  readonly actions: RowActions;
}) {
  const { color } = useTheme().theme.semantic;
  const words = `${row.further} set-up${row.further === 1 ? '' : 's'} further down`;
  return (
    <View style={STATIC.line}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={words}
        accessibilityHint="Opens its lines"
        onPress={() => onOpen(row.plays, row.next, true)}
        style={({ pressed, hovered }) => [
          styles.frame,
          styles.row,
          STATIC.press,
          STATIC.indented,
          (pressed || hovered) && { backgroundColor: color.tones.neutral.subtle },
        ]}
      >
        <Ionicons name="chevron-forward" size={14} color={color.textSecondary} />
        <Text role="caption" tone="secondary">
          {words}
        </Text>
      </Pressable>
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
        <Ionicons name={icon} size={17} />
      </Button>
    </Tip>
  );
}

/** The two moves before a line's last, numbered: "after 5.e5 Ne4"; nothing for a line that short. */
function leadIn(line: readonly Uci[]): string | undefined {
  const before = line.length - 1;
  return before < 2 ? undefined : `after ${lineText(line.slice(0, before), before - 2)}`;
}

const STATIC = StyleSheet.create({
  // As wide as its words, so its tip opens over them alone.
  heading: { alignSelf: 'flex-start' },
  // The column heads take a line of their own where the panel is too narrow for both.
  headWrap: { flexWrap: 'wrap' },
  finderHead: { paddingTop: 10, paddingBottom: 2 },
  grow: { flexGrow: 1 },
  shrink: { flexShrink: 1 },
  compact: { gap: 4 },
  empty: { paddingVertical: 8 },
  card: { overflow: 'hidden' },
  // About six rows.
  scroll: { maxHeight: 320 },
  // The foot's padding is the fade's (`FadingScroll`).
  cardRows: { paddingTop: 4 },
  mark: { width: MARK_SIZE, height: MARK_SIZE },
  title: { flexGrow: 1, flexShrink: 1, gap: 1 },
  mono: { fontFamily: fonts.mono },
  // A set-up further down the row above's tree: in by the progress mark's room and a little more.
  indented: { paddingLeft: MARK_SIZE + 24 },
  line: { flexDirection: 'row', alignItems: 'center' },
  press: { flexGrow: 1, flexShrink: 1 },
  // Grown in layout, not by hitSlop, which can't reach past the row on Android (touch.ts).
  bookmarkButton: { minWidth: touchTarget, minHeight: touchTarget },
});

/** The room a row keeps for its bookmark under a mouse; a finger's is `touchTarget` square. */
const BOOKMARK_WIDTH = 34;

/** The card's border: every Silk `Surface` draws 1px, which the rows sit inside of and the heading's line doesn't. */
const CARD_BORDER = 1;

/**
 * A density's sizes: `meter` each meter's width, and `row` a row's own
 * height or padding over the frame (a phone's rows are 44 tall under a mouse;
 * under a finger the bookmark's room makes them `touchTarget` tall).
 * `inset` is the rows' side padding, and `bookmarkInset` keeps the bookmark
 * off the card's edge, which `edge` (the card's border, if any) draws.
 */
function densityStyles(
  meter: number,
  row: ViewStyle,
  { inset, bookmarkInset, edge }: { inset: number; bookmarkInset: number; edge: number },
) {
  const bookmarkWidth = { width: BOOKMARK_WIDTH, minWidth: touchTarget };
  return StyleSheet.create({
    // A row's line across, which the column heads share; `row` sizes it down.
    frame: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: inset },
    row: { outlineOffset: -2, ...row },
    meter: { width: meter, gap: 3 },
    finder: { paddingHorizontal: inset },
    // Even where empty, so every row keeps the same room and height as one with a bookmark.
    bookmark: { ...bookmarkWidth, minHeight: touchTarget, marginRight: bookmarkInset },
    // The bookmark's room after the column heads (`ColumnHeads`), which sit outside the card.
    bookmarkRoom: { ...bookmarkWidth, marginRight: bookmarkInset + edge },
    // Flush left, as its numbers and bars are.
    column: { width: meter, alignItems: 'flex-start' },
  });
}
type Styles = ReturnType<typeof densityStyles>;

// A phone's rows run to the page's edge; a card's keep inside it. A meter fits
// its widest label on one line: a gain under 10%, such as "+7.0%".
const COMPACT = densityStyles(40, { minHeight: 44 }, { inset: 0, bookmarkInset: 0, edge: 0 });
const COMFORTABLE = densityStyles(
  44,
  { paddingVertical: 8 },
  { inset: 14, bookmarkInset: 6, edge: CARD_BORDER },
);
