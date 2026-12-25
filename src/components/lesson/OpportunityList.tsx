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
import { lineText, numberedMove } from '@/game/replay';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { opportunityMarks } from '@/lesson/marks';
import { markId } from '@/lesson/mistakes';
import {
  lessonOpportunities,
  type MistakeOpportunity,
  type SetupOpportunity,
} from '@/lesson/opportunities';
import { type GuideOutline, guideOutline } from '@/lesson/opportunityGuide';
import { opportunityKey, sameOpportunity } from '@/lesson/peek';
import type { SetupPreview } from '@/lesson/view';
import {
  bySource,
  type SavedSetup,
  savedKey,
  savedOutline,
  sourceId,
  sourceShares,
} from '@/opportunity/saved';
import { bandRatings } from '@/lichess/explorer';
import type { SetupRun } from '@/opportunity/useFinder';
import type { ReplySource } from '@/opportunity/walk';
import type { Mark, MarkedPositions } from '@/progress/progress';
import type { OpportunityName } from '@/review/address';
import { type Density, FadingScroll } from '@/theme/Narrow';
import { fonts } from '@/theme/theme';
import { touchTarget } from '@/theme/touch';
import { plural } from '@/words';

import { GuideCaption, spokenCause, STOPPED_SHORT } from './OpportunityGuide';
import {
  COLUMNS,
  MATE_MARK,
  Meters,
  metersRow,
  setupMeters,
  spokenMeters,
} from './OpportunityMeters';
import { forgetAction, saveAction } from './bookmark';
import { PointingArea } from './PointingArea';
import { MarkSlot, SPOKEN_MARKS } from './ProgressMark';
import { usePreviewPress } from './usePreviewPress';
import { Icon } from '@/components/Icon';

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
  /**
   * The learner picks a set-up with a guide (`ListRow.outline`, or a saved or
   * found one a lesson row lists), or the set-ups further down its guide: its
   * guide opens in the list's place, as a history entry of its own, with the
   * game where it is. `from` says a saved or found one's, not the lesson's.
   */
  readonly onGuide: (opportunity: PositionKey, from?: OpportunityName['from']) => void;
  /** The set-up the board previews, whose row shows as pointed at. */
  readonly previewed?: SetupPreview;
  /** The learner hovers, holds or focuses a row: the board previews its set-up. */
  readonly onPreview: (setup: SetupPreview) => void;
  /**
   * The mouse or focus leaves the list (`PointingArea`), or the finger
   * holding a row lifts: the preview ends. Moving between rows keeps one up.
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
 * Opens a row's opportunity, `opportunity` (`ListRow.next`), as a history
 * entry of its own (`opportunityHref`): the game plays `line` (`ListRow.plays`).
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
 * are estimates. Each set-up is listed once: by a lesson row the list shows,
 * else as saved, else as found; a saved or found row opens the same guide as
 * a lesson's, as does a lesson row at one, and its bookmark forgets or saves it.
 */
export function OpportunityList({
  lesson,
  band,
  line,
  progress,
  players,
  onOpen,
  onGuide,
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
  const actions: RowActions = {
    styles,
    density,
    previewed,
    onOpen,
    onGuide,
    onPreview,
    onPreviewEnd,
  };
  // Each row reads its mistake's line: once per list, not per preview.
  const rows = useMemo(() => {
    if (!shown) return NONE;
    const ranked = lessonOpportunities(shown.lesson, shown.band, shown.line);
    const marks = opportunityMarks(shown.lesson, shown.progress, ranked);
    const setups = ranked.setups.map((row, i) =>
      measuredRow(row, marks.setups[i], guideOutline(shown.lesson, row.key, shown.band)),
    );
    // The measured set-ups lead, then the mistakes no set-up holds, each part ranked apart.
    return [
      ...nestRows(setups),
      ...ranked.mistakes.map((row, i) => lessonRow(row, marks.mistakes[i])),
    ];
  }, [shown]);
  const savedKeys = useMemo(() => new Set(saved.setups.map(savedKey)), [saved.setups]);
  const foundAt = useMemo(
    () => new Map(finder.found.map((setup) => [savedKey(setup), setup])),
    [finder.found],
  );
  // A saved or found set-up the lesson lists too: the lesson's row lists it, forgets or saves
  // it, and opens its guide where the lesson stores none.
  const rowView = (row: ListRow, indented?: boolean) => {
    const { at } = row.setup;
    const isSaved = savedKeys.has(at);
    const foundSetup = isSaved ? undefined : foundAt.get(at);
    return (
      <Row
        key={row.next}
        row={row}
        actions={actions}
        guideFrom={row.outline ? undefined : isSaved ? 'saved' : foundSetup && 'found'}
        bookmark={
          isSaved
            ? forgetAction(() => saved.onUnsave(at))
            : foundSetup && saveAction(finder.onSave, foundSetup)
        }
        indented={indented}
      />
    );
  };
  // A lesson that marks none of the opponent's mistakes lists the saved and the finder's alone.
  const list = rows.map((row) => (
    <Fragment key={markId(row.setup.at, row.setup.mistake)}>
      {rowView(row)}
      {row.nested?.map((child) => rowView(child, true))}
      {row.further ? <FurtherRow row={row} further={row.further} actions={actions} /> : null}
    </Fragment>
  ));
  // The set-ups the lesson's rows show, top and indented: those set-ups list there alone.
  const listed = useMemo(
    () => new Set(rows.flatMap((row) => [row, ...(row.nested ?? [])]).map(({ setup }) => setup.at)),
    [rows],
  );
  const savedRows = useSavedRows(saved.setups, listed);
  const finderRows = useFinderRows(finder.found, listed, savedKeys);
  const found = (
    <>
      <SavedPart groups={savedRows} onUnsave={saved.onUnsave} actions={actions} />
      <FinderPart finder={finder} rows={finderRows} actions={actions} />
    </>
  );
  // The column heads show only where some row does.
  const anyRow = rows.length > 0 || savedRows.length > 0 || finderRows.length > 0;
  return (
    <PointingArea onLeave={onPreviewEnd} style={compact ? undefined : STATIC.fill}>
      <Stack style={compact ? STATIC.compact : [labelled, STATIC.fill]}>
        <View style={[STATIC.line, STATIC.headWrap]}>
          <ListHeading players={players} />
          {anyRow ? <ColumnHeads styles={styles} /> : null}
        </View>
        {compact ? (
          <View>
            {list}
            {found}
          </View>
        ) : (
          <Surface elevation="sunken" border="subtle" radius="md" style={STATIC.card}>
            {/* A long list scrolls in its card, in the height the panel gives it. */}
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
function ListHeading({ players }: { readonly players?: string }) {
  return (
    <HeadingTip tip={listTip(players)} style={STATIC.heading}>
      <Eyebrow>Opportunities</Eyebrow>
    </HeadingTip>
  );
}

/** A row of a saved or found set-up, and the set-up as its bookmark saves it. */
interface SetupRow {
  readonly row: ListRow;
  readonly saveable: SavedSetup;
}

/**
 * `setups`, the saved set-ups, as rows: those `listed` (a lesson row the list
 * shows) left out, one group per source (`bySource`), so no score ranks
 * beside another source's. Each row replays its line: once per change of the
 * saved set-ups, not per render.
 */
function useSavedRows(setups: readonly SavedSetup[], listed: ReadonlySet<PositionKey>) {
  return useMemo(
    () =>
      bySource(setups)
        .map(({ source, setups: group }) => ({
          source,
          rows: group.filter((setup) => !listed.has(savedKey(setup))).map(setupRow),
        }))
        .filter(({ rows }) => rows.length),
    [setups, listed],
  );
}

/**
 * The finder's set-ups as rows, but for those `listed` (a lesson row the list
 * shows) or `saved`, which list there. Once per run's answer, not per render.
 */
function useFinderRows(
  found: readonly SavedSetup[],
  listed: ReadonlySet<PositionKey>,
  saved: ReadonlySet<PositionKey>,
): readonly SetupRow[] {
  return useMemo(
    () =>
      found
        .filter((setup) => !listed.has(savedKey(setup)) && !saved.has(savedKey(setup)))
        .map(setupRow),
    [found, listed, saved],
  );
}

/** The saved set-ups' rows, one group per source under its own heading and source chip. Each row's bookmark forgets it. */
function SavedPart({
  groups,
  onUnsave,
  actions,
}: {
  readonly groups: ReturnType<typeof useSavedRows>;
  readonly onUnsave: (key: PositionKey) => void;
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
      {rows.map(({ row }) => (
        <Row
          key={row.next}
          row={row}
          actions={actions}
          guideFrom="saved"
          bookmark={forgetAction(() => onUnsave(row.next))}
        />
      ))}
    </View>
  ));
}

const SAVED_TIP =
  'Set-ups you saved, kept on this device with their lines. The lesson plays each mistake like its own: your cue, then your answer.';

/**
 * The set-up estimate's part of the list: its heading, source chip and
 * button (`finderAction`), then its set-ups best first (`rows`), each with a
 * bookmark that saves it (`FinderProps.onSave`). A spinner shows while it runs.
 */
function FinderPart({
  finder: { run, found, from, source, onFind, onSave },
  rows,
  actions,
}: {
  readonly finder: FinderProps;
  readonly rows: readonly SetupRow[];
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
      {/* Each set-up is entered into its own position (the estimate keeps one per position), so `next` keys its row. */}
      {rows.map(({ row, saveable }) => (
        <Row
          key={row.next}
          row={row}
          actions={actions}
          guideFrom="found"
          bookmark={saveAction(onSave, saveable)}
        />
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
  "Looks for set-ups from the board's position, on this device: moves of yours after which players at this level often go wrong. Each is estimated from Stockfish's quick look at the replies players are likely to make, nearest first.";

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
  const tip = `${sourceShares(source)} These rows rank apart from the guide's.`;
  if (source.from === 'lichess') return { label: `lichess ${bandRatings(source.band)}`, tip };
  return {
    label: `Maia ${source.rating}`,
    tip: `${tip} Sign in with lichess to count real games.`,
  };
}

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
const NONE: readonly ListRow[] = [];

/** What pressing a row that opens a guide does, for screen readers. */
const OPENS_GUIDE = 'Opens its lines';

/** What a row shows, from the lesson's set-up (`measuredRow`) or mistake (`lessonRow`), or a saved or found set-up (`setupRow`). */
interface ListRow {
  /** The moves from the start through the move the row names. */
  readonly line: readonly Uci[];
  /**
   * What a press plays: `line`, or for a set-up, up to the learner's entering
   * move. A set-up with a guide opens it instead (`outline`, or the guide of a
   * saved or found set-up at a lesson row the lesson stores no lines for).
   */
  readonly plays: readonly Uci[];
  /** The row's key, which opening it names: a set-up row's set-up, else the position its mistake leads to (since lines transpose). */
  readonly next: PositionKey;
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
  /** A set-up the lesson guides: its guide's outline, whose line the row reads as cause and effect; the guide opens in the list's place. */
  readonly outline?: GuideOutline;
  /** The listed set-ups further down its guide's tree, indented under it (`nestRows`). */
  readonly nested?: readonly ListRow[];
  /** How many set-ups further down its tree aren't rows of their own under it. */
  readonly further?: number;
}

/**
 * A measured set-up as a row: a press plays up to the learner's entering
 * move, for the learner to play it (Definition), and a preview shows its
 * likeliest cue. Set up is its reach, Trapped the share of its lines that end
 * above the baseline, Gain what each of those pays. Its name is its guide's,
 * else its likeliest named cue's.
 */
function measuredRow(
  setup: SetupOpportunity,
  mark: Mark | undefined,
  outline: GuideOutline | undefined,
): ListRow {
  const { key, san, line, cues } = setup;
  const [likeliest] = cues;
  // A guided row's likeliest mistake is its guide's, as its caption says.
  const cause = outline?.cause;
  return {
    line,
    plays: line.slice(0, -1),
    outline,
    next: key,
    setup: {
      kind: 'setup',
      at: key,
      ...(cause
        ? { mistake: cause.reply.move.uci, reply: cause.reply.answer?.uci, mates: cause.mates }
        : { mistake: likeliest.move.uci, reply: likeliest.reply, mates: likeliest.mates }),
      ...(outline?.idea?.ideas && { ideas: outline.idea.ideas }),
    },
    san,
    name: outline?.name ?? cues.find(({ move }) => move.mistake?.name)?.move.mistake?.name,
    ...setupMeters(setup),
    mark,
    hint: outline ? OPENS_GUIDE : 'Plays the line up to your set-up move',
  };
}

/**
 * `rows`, the set-ups ranked best first, with each one further down a higher
 * row's guide moved under it, indented; the ones no row of the list shows
 * only counted (`ListRow.further`). A guide's `nested` holds the set-ups at
 * every depth, so this needs no walk of its own.
 */
function nestRows(rows: readonly ListRow[]): ListRow[] {
  const byKey = new Map(rows.map((row) => [row.next, row]));
  const placed = new Set<PositionKey>();
  const top: ListRow[] = [];
  for (const row of rows) {
    if (placed.has(row.next)) continue;
    placed.add(row.next);
    const nested: ListRow[] = [];
    // The set-ups further down that no row of the list shows.
    let further = 0;
    for (const next of row.outline?.nested ?? []) {
      const child = byKey.get(next);
      if (!child) further++;
      else if (!placed.has(next)) {
        placed.add(next);
        nested.push(child);
      }
    }
    top.push({ ...row, nested, further });
  }
  return top;
}

const lessonRow = (
  { key, move, san, line, next, reply, reach, share, mates, gain }: MistakeOpportunity,
  mark: Mark | undefined,
): ListRow => ({
  line,
  plays: line,
  next,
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
 * A saved or found set-up as a row, opening its guide (from its own lines):
 * its line read as cause and effect, previewing its likeliest mistake. Its
 * meters are its source's: Set up its reach from where it was found,
 * Trapped and Gain an estimate's (the share of replies that are mistakes,
 * what each of those pays) until a measure walks its lines.
 */
function setupRow(setup: SavedSetup): SetupRow {
  const { line, reach, trapped, gain } = setup;
  const outline = savedOutline(setup);
  // Every saved or found set-up holds a mistake (`parseSavedSetups`, the estimate's rule).
  const { reply, mates } = outline.cause!;
  const row: ListRow = {
    line,
    plays: line.slice(0, -1),
    outline,
    next: outline.key,
    setup: {
      kind: 'setup',
      at: outline.key,
      mistake: reply.move.uci,
      reply: reply.answer?.uci,
      mates,
    },
    san: outline.entering.san,
    reach,
    share: trapped,
    gain,
    hint: OPENS_GUIDE,
  };
  return { row, saveable: setup };
}

/**
 * What every row shares: its density's styles, the set-up previewed, and
 * what pressing or pointing at a row does.
 */
type RowActions = Pick<
  Props,
  'density' | 'previewed' | 'onOpen' | 'onGuide' | 'onPreview' | 'onPreviewEnd'
> & {
  readonly styles: Styles;
};

/**
 * A row: its name beside its meters, over its moves on the row's whole width,
 * since they are longer than most names. Pressing it opens its opportunity
 * (`OpenOpportunity`), or its guide. A mouse moving on it, a finger holding it
 * or keyboard focus previews its set-up on the board
 * (`ListRow.setup`), until the mouse or focus leaves the list or the finger
 * lifts; a hold plays nothing. A set-up that changes while previewed is
 * previewed anew. A saved or found set-up's bookmark, beside it, forgets or
 * saves it; every row keeps the bookmark's room, so the meters line up down
 * the list.
 */
function Row({
  row,
  actions: { styles, density, previewed, onOpen, onGuide, onPreview, onPreviewEnd },
  guideFrom,
  bookmark,
  indented,
}: {
  readonly row: ListRow;
  readonly actions: RowActions;
  /** The row is a saved or found set-up's, or a lesson's whose lines one of those has: a press opens that one's guide. */
  readonly guideFrom?: OpportunityName['from'];
  readonly bookmark?: IconAction;
  /** A set-up further down the row above's tree, set in under it. */
  readonly indented?: boolean;
}) {
  const { color } = useTheme().theme.semantic;
  const { san, line, name, reach, share, gain, mark, setup, outline } = row;
  const { mates } = setup;
  const opens = guideFrom ? setup.at : outline && row.next;
  const pointed = previewed !== undefined && sameOpportunity(previewed, setup);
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
  const mistake = numberedMove(san, line.length);
  // Without a name, the two moves before it tell apart one mistake played after several.
  const caption = name ? mistake : leadIn(line);
  const [hinted, hintText] = useSpokenHint(opens ? OPENS_GUIDE : row.hint);
  return (
    <View style={STATIC.line}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          name,
          mistake,
          outline ? spokenCause(outline) : !name && caption,
          ...spokenMeters({ reach, share, gain }),
          mates && 'punished with mate',
          mark && SPOKEN_MARKS[mark],
        ]
          .filter(Boolean)
          .join(', ')}
        {...hinted}
        onPress={() => (opens ? onGuide(opens, guideFrom) : onOpen(row.plays, row.next))}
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
              <Text role="body" numberOfLines={2} style={STATIC.shrink}>
                {name ?? <Notation>{mistake}</Notation>}
              </Text>
              {/* A guided row's caption marks its mate. */}
              {mates && !outline ? (
                <Text role="body" tone="danger">
                  {` ${MATE_MARK}`}
                </Text>
              ) : null}
            </View>
            <Meters reach={reach} share={share} gain={gain} meter={styles.meter} />
          </View>
          <View style={STATIC.moves} aria-hidden>
            {/* Here, not beside the name, which has the least room to spare. */}
            {mark ? <MarkSlot mark={mark} /> : null}
            <View style={STATIC.shrink}>
              {outline ? (
                <GuideCaption guide={outline} compact={density === 'compact'} />
              ) : caption ? (
                <Text role="caption" tone="secondary" style={STATIC.mono} numberOfLines={1}>
                  <Notation>{caption}</Notation>
                </Text>
              ) : null}
            </View>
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
  further,
  actions: { styles, onGuide },
}: {
  readonly row: ListRow;
  /** How many: `row.further`, once there are some. */
  readonly further: number;
  readonly actions: RowActions;
}) {
  const { color } = useTheme().theme.semantic;
  const words = `${plural(further, 'set-up')} further down`;
  const [hinted, hintText] = useSpokenHint(OPENS_GUIDE);
  return (
    <View style={STATIC.line}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={words}
        {...hinted}
        onPress={() => onGuide(row.next)}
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
