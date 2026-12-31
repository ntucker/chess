import {
  a11yState,
  MotionList,
  MotionView,
  Pressable,
  Progress,
  Stack,
  Surface,
  Text,
  Tooltip,
  useTheme,
} from '@reactive/silk-native';
import {
  type ComponentProps,
  type ComponentRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Text as Span, StyleSheet, View, type ViewStyle } from 'react-native';

import { candidateTone } from '@/lesson/drawings';
import type { ListProps } from '@/lesson/guideList';
import { shownRows } from '@/lesson/guidance';
import type { Uci } from '@/lesson/lesson';
import { isWayToTrap, type TrapStep } from '@/lesson/opportunityGuide';
import { type GuessBasis, replyShare, rowShares } from '@/lesson/rowShares';
import { bookLabel, type Candidate, neverPlayed } from '@/lesson/select';
import { type CountedShare, playedOnce } from '@/lesson/share';
import type { TrapChance, TrapOdds, TrapOption } from '@/lesson/trapOdds';
import type { LiveShares } from '@/opportunity/walk';
import { hovers, keyboardFocused } from '@/pointing';
import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { Notation } from '@/components/Notation';
import { type BookLabel, chanceText, type EngineVerdict, lostPercent } from '@/analysis/quality';
import { QualityBadge, qualityTip, verdictText } from '@/components/QualityBadge';
import { useSpokenHint } from '@/components/SpokenHint';
import { HeadingTip, InfoMark, MaybeTip, Tip, TIPPED_TEXT } from '@/components/Tip';
import type { Mark } from '@/progress/progress';
import { NARROW_CSS_LOADS, NARROW_PX, spokenOnly } from '@/theme/narrow';
import { type Density, useKeepInView } from '@/theme/Narrow';
import { fonts, lineHeightOf, monoWidth } from '@/theme/theme';
import { touchPadding } from '@/theme/touch';
import { toneColors } from '@/theme/drawingTones';
import { qualityLooks } from '@/theme/moveQuality';

import {
  BEST_DEFENCE,
  MATE_MARK,
  SET_UP,
  TRAPPED_ICON,
  type TrapWords,
  trapWords,
} from './OpportunityMeters';
import {
  DOUBT_ICON,
  DoubtIcon,
  DoubtMark,
  GUESSED_HABIT,
  HABIT_ICON,
  guessText,
  OnceMark,
  PLAYED_ONCE,
  playedText,
  spokenGames,
  spokenOnce,
} from './PlayedCount';
import { MarkLegend, MarkSlot, SPOKEN_MARKS } from './ProgressMark';
import { ShareBar, ShareKey } from './ShareBar';
import { GuideName } from './GuideName';
import { LOADING } from './status';
import { Icon } from '@/components/Icon';

interface Props extends ListProps {
  /** The shares asked for at the position, which every row shows once they are in (`rowShares`). */
  readonly live?: LiveShares;
  /** The `rare` rows show. */
  readonly rareShown: boolean;
  /** The learner shows or hides the rare rows. */
  readonly onShowRare: (shown: boolean) => void;
  /** The row previewed, whether its row is pointed at or its piece dragged onto its square. */
  readonly pointed?: Uci;
  /** The row whose move picked the lesson loading, which shows the wait. */
  readonly loadingMove?: Uci;
  /** The row of the move a reviewed game played here: a check. */
  readonly played?: Uci;
  /** Where it was played, in the check's tooltip: the game reviewed unless said ("Played in your line"). */
  readonly playedTip?: string;
  /** The rows are the learner's to play now; otherwise they only preview. */
  readonly playable: boolean;
  readonly onPlay: (candidate: Candidate) => void;
  /**
   * The learner points at a row: the mouse moves over it, keyboard focus
   * lands on it, or a finger holds it (or taps it, when it isn't playable).
   * `time` is when, for the mouse (see `PeekAction`).
   */
  readonly onPoint: (uci: Uci, time?: number) => void;
  /**
   * Keyboard focus moves on past the list. The preview ends first, so the
   * idea card focus lands in shows the position's own notes.
   */
  readonly onTabOut: () => void;
  /**
   * `compact`, a phone's pane: the rows alone, each on a short line, which
   * the layout scrolls. `comfortable`, a wide panel: a heading with a key to
   * the marks, over the rows on a card, each with its share drawn as a bar.
   */
  readonly density: Density;
}

/**
 * A list of moves at the position on the board, one row each: `listProps`
 * says which moves, and `rowShares` which show their share of the games.
 * Stockfish's best after the guide's moves (`engineBest`) is marked as the
 * top engine move, and rare rows show when the learner asks for them, last or under their heading.
 * After them come the moves only the other side's guides have (`facingRows`), under whose they are;
 * what those guides say of any row's move, it says under it (`facing`).
 *
 * Every row whose move serves an opportunity says how under it (`steps`):
 * leads to a trap, sets it, or punishes the mistake. Before the mistake, it
 * says how often the opponent then falls in by the learner's best line, where
 * counted, and opens to each option the learner has and its traps
 * (`TrapsOpened`). Where Stockfish judges the list
 * (`verdicts`), every row says in pawns how its move changes the position,
 * empty until Stockfish has judged it.
 * A mistake's cost in winning chances is said in its badge's tooltip, so
 * the row's numbers are only pawns and shares; until Stockfish has judged
 * the move, only its label says it.
 *
 * Pointing at a row previews its move on the board; pressing it plays the move when it's the
 * learner's to play. Each row's dot matches its arrow on the board; the dot of a row the board
 * draws no arrow for is hollow: a rare row's, an opportunity's added row, one of Stockfish's top
 * moves but its best, one only the other side's guides have, or a move the person played against has
 * never played (Stockfish's own arrow marks it where it is the best). Against a person with games from here (`theirs`), every row says
 * in how many of them they played its move, beside a tick at how often players at their level do
 * (`ShareBar`); a comfortable list's key says how many games they have, and a compact one leaves
 * that to each count's tooltip. A move they played once says that it is no habit yet. Where they
 * have no game and their moves are guessed, the bars are striped, and a move they play more than
 * their level says what tells so. The moves at a position of several guides are grouped
 * by guide, under its name, or as shared (`Candidate.under`). A row's progress mark ends it, and a
 * comfortable list's key beside the heading names the marks it shows (a compact one's rows still
 * say theirs to screen readers).
 */
export function CandidateList({
  heading,
  shareTip,
  theirs,
  owner,
  position,
  candidates,
  engineBest,
  book,
  verdicts,
  opportunities,
  steps,
  stepRows,
  facingRows,
  facing,
  trapsBy,
  person,
  rare,
  rareShown,
  home,
  live,
  onShowRare,
  main,
  pointed,
  loadingMove,
  played,
  playedTip = 'Played in the game',
  marks,
  leadsTo,
  playable,
  onPlay,
  onPoint,
  onTabOut,
  leadsAlways,
  density,
}: Props) {
  const { rows, headingTip } = rowShares({
    candidates,
    engineBest,
    stepRows,
    facingRows,
    rare,
    rareShown,
    home,
    live,
    steps,
    shareTip,
    theirs,
  });
  // The Maia that plays on for a person is compared with nobody.
  const beside = theirs && !('estimates' in theirs) ? theirs : undefined;
  const compared = beside !== undefined;
  // Every row keeps room for a share once one has one, so the columns line up.
  const shareSlot = compared || rows.some(({ share }) => share !== undefined);
  const guesses = compared && 'guesses' in beside;
  const compact = density === 'compact';
  // Counts are as wide as the longest there could be, so the bars line up too. Larger text gets
  // them no more room than that, as the moves need it: they shrink to it (`COUNT_TO_LINE`).
  // The longest count is a move played in every game: a share of 1.
  const countLength = Math.max(
    0,
    ...rows.map(({ ofGames, guessed, share }) => {
      const longest = ofGames
        ? playedText({ share: 1, ofGames }, compared)
        : guessed && playedText({ guessed, share });
      return longest?.length ?? 0;
    }),
    // Room for the guesses before they are in, too, so they move nothing.
    guesses ? guessText(0.5).length : 0,
  );
  // Never narrower than a share, so that a lone digit's tooltip isn't harder to tap than one.
  const countWidth = countLength
    ? Math.max(COMPACT_SHARE, monoWidth('caption', countLength))
    : undefined;
  const shownMarks = new Set(
    rows.map(({ candidate }) => marks.get(candidate.move.uci)).filter((mark) => mark !== undefined),
  );
  const words = trapWords(trapsBy, person);
  // A comfortable list's heading already says its own source; a compact one has none.
  const rowTip = (tip?: string) => (compact || tip !== headingTip ? tip : undefined);
  const styles = compact ? COMPACT : COMFORTABLE;
  // The row whose traps show, at the position it was opened in.
  const [opened, setOpened] = useState<{ readonly position: string; readonly uci: Uci }>();
  const openedHere = opened?.position === position ? opened.uci : undefined;
  const labelled = useLabelled();
  // The other side's guides' rows come after the toggle of the learner's own rare ones.
  const own = rows.filter(({ candidate }) => !candidate.facing).length;
  const rowViews = rows.map(
    ({ candidate, share, ofGames, level, guessed, guessedFrom, shareTip: tip }, index) => [
      startsGroup(rows[index - 1]?.candidate, candidate) ? (
        <MotionView key={`guide ${candidate.under}`} id={`guide ${candidate.under}`}>
          <GroupHead guide={candidate.under} divided={index > 0} styles={styles} />
        </MotionView>
      ) : null,
      <MotionView key={candidate.move.uci} id={candidate.move.uci}>
        <Row
          candidate={candidate}
          main={candidate === main}
          topEngine={candidate === engineBest}
          added={stepRows.includes(candidate) || !!candidate.facing}
          book={book.get(candidate.move.uci) ?? bookLabel(candidate.move)}
          judged={verdicts !== undefined}
          verdict={verdicts?.get(candidate.move.uci)}
          opportunity={opportunities.has(candidate.move.uci)}
          step={steps?.get(candidate.move.uci)}
          words={words}
          opened={candidate.move.uci === openedHere}
          onOpen={(open) => setOpened(open ? { position, uci: candidate.move.uci } : undefined)}
          pointed={candidate.move.uci === pointed}
          loading={candidate.move.uci === loadingMove}
          playedTip={candidate.move.uci === played ? playedTip : undefined}
          mark={marks.get(candidate.move.uci)}
          // Every row keeps room for a mark once one has one, so their shares line up.
          markSlot={shownMarks.size > 0}
          leadsTo={compact && !leadsAlways(candidate) ? undefined : leadsTo(candidate)}
          named={candidate.named}
          facing={facing.get(candidate.move.uci)}
          styles={styles}
          share={share}
          ofGames={ofGames}
          level={level}
          guessed={guessed}
          guessedFrom={guessedFrom}
          shareSlot={shareSlot}
          compared={compared}
          countWidth={countWidth}
          shareTip={rowTip(tip)}
          playable={playable}
          onPlay={onPlay}
          onPoint={onPoint}
          onTabOut={
            index === rows.length - 1 && (candidate.facing || !rare.length) ? onTabOut : undefined
          }
        />
      </MotionView>,
    ],
  );
  // Showing or hiding the rare rows, or a row's traps, slides the rows below; rare rows fade in or out.
  // Another position's moves are another list, so leaving one with its rare rows shown
  // swaps the rows at once instead of fading them, while rows reordered in one position
  // (a deeper search re-ranking Stockfish's) still glide.
  const list = (
    <MotionList key={position} layoutDependency={`${rareShown} ${openedHere}`}>
      {rowViews.slice(0, own).flat()}
      {rare.length ? (
        <MotionView id={RARE_TOGGLE}>
          <RareToggle
            styles={styles}
            count={rare.length}
            shown={rareShown}
            onToggle={() => onShowRare(!rareShown)}
            onTabOut={facingRows.length ? undefined : onTabOut}
          />
        </MotionView>
      ) : null}
      {rowViews.slice(own).flat()}
    </MotionList>
  );
  const title = owner ? `${owner}'s ${heading}` : heading;
  if (compact) {
    return (
      <View>
        {/* No room to show it, but screen readers still hear whose moves these are. */}
        <Text style={spokenOnly}>{title}</Text>
        {list}
      </View>
    );
  }
  return (
    <Stack style={labelled}>
      <View style={styles.head}>
        {headingTip ? (
          <HeadingTip tip={headingTip}>
            <Eyebrow>{title}</Eyebrow>
          </HeadingTip>
        ) : (
          <Eyebrow>{title}</Eyebrow>
        )}
        {beside ? <ShareKey theirs={beside} /> : null}
        <MarkLegend marks={shownMarks} />
      </View>
      <Surface elevation="sunken" border="subtle" radius="md" style={styles.list}>
        {list}
      </Surface>
    </Stack>
  );
}

/** Whether `row` goes under another heading than the one `before` it, or under none after one that does. */
const startsGroup = (before: Candidate | undefined, row: Candidate) => before?.under !== row.under;

/** What sets the rows of `guide` apart: a rule from the rows before them, if any (`divided`), and its name. */
function GroupHead({
  guide,
  divided,
  styles,
}: {
  /** Its title; none over the rows after the last guide's, which are no guide's. */
  readonly guide: string | undefined;
  readonly divided: boolean;
  readonly styles: Styles;
}) {
  const { color } = useTheme().theme.semantic;
  return (
    <View style={divided && [styles.divided, { borderTopColor: color.borderSubtle }]}>
      {guide ? <GuideName style={styles.guide}>{guide}</GuideName> : null}
    </View>
  );
}

/** The rare toggle's key among the rows' moves. */
const RARE_TOGGLE = 'rare-toggle';

/** The last row of a list with rare candidates: shows or hides them. */
function RareToggle({
  styles,
  count,
  shown,
  onToggle,
  onTabOut,
}: {
  readonly styles: Styles;
  readonly count: number;
  readonly shown: boolean;
  readonly onToggle: () => void;
  readonly onTabOut?: () => void;
}) {
  const { theme } = useTheme();
  // Never singular: a list hides rare rows only when at least FEWEST_RARE are rare.
  const label = shown ? 'Hide rarer replies' : `Show ${count} rarer replies`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...a11yState({ expanded: shown })}
      onPress={onToggle}
      onKeyDown={tabOut(onTabOut)}
      style={({ hovered, pressed }) => [
        styles.row,
        styles.toggle,
        (hovered || pressed) && { backgroundColor: theme.semantic.color.tones.neutral.subtle },
      ]}
    >
      <Text role="caption" tone="secondary">
        {styles.compact ? (shown ? 'Fewer' : `+${count} more`) : label}
      </Text>
    </Pressable>
  );
}

/**
 * A key handler calling `onTabOut` on a forward Tab, before the browser moves
 * focus, so it lands among the notes shown next.
 */
const tabOut = (onTabOut?: () => void) => (event: unknown) => {
  const { key, shiftKey } = event as ReactKeyboardEvent;
  if (key === 'Tab' && !shiftKey) onTabOut?.();
};

/** What a row says of its move (`describeRow`), with the move's share of the games, when worth showing. */
interface RowFacts extends CountedShare {
  readonly candidate: Candidate;
  /** The list compares a person's shares with their level's (`level`), so every bar is drawn, and every row spoken, for that: also before the level's arrive, so a tick moves nothing. */
  readonly compared: boolean;
  /** One of Stockfish's moves listed after the guide's: marked as its top move. */
  readonly topEngine: boolean;
  /** Its label where it is a book move: a guide's, or one an opportunity's line adds. */
  readonly book?: BookLabel;
  /**
   * Stockfish judges the list's moves, so the row shows how its move changes
   * the position for the learner, in pawns ("+2.9"), and `verdict`'s badge,
   * keeping room for both until it has one.
   */
  readonly judged: boolean;
  readonly verdict?: EngineVerdict;
  /** The row is an opportunity: one of the list's `opportunities`. */
  readonly opportunity: boolean;
  /** What its move does in a trap. */
  readonly step?: TrapStep;
  /** What its caption and tooltips say of that step. */
  readonly words: TrapWords;
  /** Where a review's move was played, on the row of that move. */
  readonly playedTip?: string;
  readonly mark?: Mark;
  /** Whose games the share counts, in a tooltip on it. */
  readonly shareTip?: string;
  /** The share guesses how likely a person is to play the move. */
  readonly guessed?: true;
  /** What such a guess rests on, where the person plays the move more than others (`rowShares`). */
  readonly guessedFrom?: GuessBasis;
  /** Where the move leads, where the list says so at its density. */
  readonly leadsTo?: string;
  /** The titles of the guides it names (`Candidate.named`). */
  readonly named?: readonly string[];
  /** What the other side's guides say of the move (`ListProps.facing`). */
  readonly facing?: string;
  readonly playable: boolean;
  /** The list's density's styles. */
  readonly styles: Styles;
}

interface RowProps extends RowFacts {
  readonly main: boolean;
  /** A move only an opportunity or the other side's guides list (`stepRows`, `facingRows`). */
  readonly added: boolean;
  /** Its traps show under it, by the learner's next move. */
  readonly opened: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly pointed: boolean;
  /** Its move picked the lesson loading: a sweep along its foot shows the wait. */
  readonly loading: boolean;
  /** Some row of the list has a mark, so this one keeps room for one. */
  readonly markSlot: boolean;
  /** Some row of the list shows a share, so this one keeps room for one. */
  readonly shareSlot: boolean;
  /** Beside a person's games, how often players at their level play its move. */
  readonly level?: number;
  /** The width each row keeps for its count or guess where the list shows either (`playedText`). */
  readonly countWidth?: number;
  readonly onPlay: (candidate: Candidate) => void;
  /** As the list's `onPoint`. */
  readonly onPoint: (uci: Uci, time?: number) => void;
  /** Tab (forward) leaves this row for whatever follows the list. */
  readonly onTabOut?: () => void;
}

function Row({
  candidate,
  main,
  topEngine,
  added,
  book,
  judged,
  verdict,
  opportunity,
  step,
  words,
  opened,
  onOpen,
  pointed,
  loading,
  playedTip,
  mark,
  markSlot,
  leadsTo,
  named,
  facing,
  styles,
  share,
  ofGames,
  level,
  guessed,
  guessedFrom,
  shareSlot,
  compared,
  countWidth,
  shareTip,
  playable,
  onPlay,
  onPoint,
  onTabOut,
}: RowProps) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const { move, san, engine } = candidate;
  const tone = toneColors[candidateTone(candidate, main, opportunity)];
  // The board marks Stockfish's best, the top move listed beside the guide's.
  // A reply the person played against never plays is dimmed.
  const unplayed = neverPlayed(candidate);
  const hollow = candidate.rare || added || unplayed || (engine && !main && !topEngine);
  const point = () => onPoint(move.uci);
  // All worked out in one call before the hooks, and only read after them: the React
  // Compiler keeps nothing that a hook call splits, and a list draws again at each depth.
  const {
    beside,
    guides,
    caption: stepPart,
    leads,
    odds,
    after,
    habit,
    shareCell,
    label,
    hint,
    explained,
  } = describeRow({
    candidate,
    topEngine,
    book,
    judged,
    verdict,
    opportunity,
    step,
    words,
    playedTip,
    mark,
    share,
    ofGames,
    guessed,
    guessedFrom,
    compared,
    shareTip,
    leadsTo,
    named,
    facing,
    playable,
    styles,
  });
  // Read after the label.
  const [hinted, hintText] = useSpokenHint(hint);
  // Keyboard focus shows the same explanations beside the row, as its
  // tooltips only open on a pointer (they take no focus inside the row's button).
  const row = useRef<ComponentRef<typeof View>>(null);
  const [explaining, setExplaining] = useState(false);
  const [pressed, setPressed] = useState(false);
  // Its traps open under it, perhaps past the list's foot: they come into view with it as they
  // open, but not where the list comes back with them open. In a layout effect, before the list
  // starts its glides, so they start from where the scroll leaves the rows.
  const [box, keepInView] = useKeepInView();
  const showTraps = useEffectEvent(keepInView);
  const wasOpen = useRef(opened);
  useLayoutEffect(() => {
    if (opened && !wasOpen.current) showTraps();
    wasOpen.current = opened;
  }, [opened]);

  const bar = (
    <ShareBar
      share={share}
      guessed={guessed}
      compared={compared}
      level={level}
      tone={tone}
      width={styles.compact ? undefined : compared ? COMPARED_BAR : BAR}
    />
  );
  const stepText = stepPart && (
    <Text
      role="caption"
      tone={stepTone(candidate)}
      // The words that open a row name the learner's move last: they run on rather than lose it.
      numberOfLines={odds ? undefined : 1}
      style={styles.step}
    >
      <Notation>{stepPart.shows}</Notation>
    </Text>
  );
  const afterTip = after ? (
    <Tip tip={after.tip} style={odds ? STATIC.besideToggle : STATIC.tipped}>
      {after.inRow}
    </Tip>
  ) : null;
  const habitNote = habit ? (
    <MaybeTip tip={habit.tip} style={STATIC.tipped}>
      <HabitNote icon={habit.icon} shows={habit.shows} size={styles.badgeSize - 2} />
    </MaybeTip>
  ) : null;
  // The guides it names, where the move leads or the trap's step, then whether it is a person's
  // habit: a line under the row's. A row that opens has them in `footLines` instead, since a
  // button can't hold another.
  const caption =
    !odds && (guides || stepText || leads || habitNote) ? (
      // What the line has no room for goes under the rest.
      <View style={[styles.title, STATIC.wraps]}>
        {guides?.shows}
        {stepText}
        {leads ? (
          <Text role="caption" tone="secondary" numberOfLines={1} style={styles.step}>
            <Notation>{leads.shows}</Notation>
          </Text>
        ) : null}
        {afterTip}
        {habitNote}
      </View>
    ) : null;
  const footLines = odds ? (
    <>
      <View style={[styles.title, STATIC.wraps]}>
        {guides?.shows}
        <View style={[styles.title, STATIC.shrinks]}>
          <TrapsToggle
            // The words it shows come first, so saying them by voice presses it, not the row.
            label={sentences([stepPart?.spoken, `Traps after ${san}`])}
            open={opened}
            onOpen={onOpen}
            onFocus={point}
            onTabOut={onTabOut}
            tone={stepTone(candidate)}
          >
            {stepText}
          </TrapsToggle>
          {afterTip}
        </View>
      </View>
      {/* In a line of its own, so a tap beside it is the row's, not its tooltip's. */}
      {habitNote && <View style={styles.title}>{habitNote}</View>}
    </>
  ) : null;
  // What a press on the row does, on its button or beside its toggle.
  const press = {
    onPress: playable ? () => onPlay(candidate) : point,
    onLongPress: point,
    onPressIn: () => setPressed(true),
    onPressOut: () => setPressed(false),
  };

  return (
    <View
      ref={box}
      // On the first move, replacing the preview before mid-slide. A move, not
      // an enter: a list that changes under a still mouse previews nothing
      // until the mouse moves. Leaving keeps the preview (the screen ends it),
      // so the learner can go on to its notes; a row crossed on the way there,
      // for less than `HOLD_MS`, gives the card back to the row held before.
      onPointerMove={({ nativeEvent, timeStamp }) => {
        if (!pointed && hovers(nativeEvent.pointerType)) onPoint(move.uci, timeStamp);
      }}
      style={[
        styles.box,
        (pointed || (pressed && playable)) && { backgroundColor: color.tones.neutral.subtle },
      ]}
    >
      <Pressable
        ref={row}
        accessibilityRole="button"
        accessibilityLabel={label}
        // Never disabled: a row that doesn't play still previews its move.
        {...hinted}
        {...press}
        onKeyDown={odds ? undefined : tabOut(onTabOut)}
        onFocus={(event) => {
          point();
          if (keyboardFocused(event)) setExplaining(true);
        }}
        onBlur={() => setExplaining(false)}
        style={[styles.row, odds && styles.rowOverFoot]}
      >
        <View style={styles.line}>
          <View
            style={[
              styles.dot,
              hollow ? { borderWidth: 2, borderColor: tone } : { backgroundColor: tone },
            ]}
          />
          <View style={[styles.title, styles.move]}>
            <Text
              role="body"
              tone={unplayed ? 'secondary' : undefined}
              style={styles.san}
              {...SHRINK_TO_LINE}
            >
              <Notation>{san}</Notation>
            </Text>
            <PartsBeside parts={beside} />
          </View>
          {judged || shareSlot ? (
            <View
              style={
                styles.compact && [
                  styles.numbersOverBar,
                  countWidth !== undefined && { minWidth: Math.max(COMPACT_SCORE, countWidth) },
                ]
              }
            >
              <View
                style={[
                  styles.numbers,
                  // "0.0" close to "0" would read as one number.
                  styles.compact && countWidth !== undefined && { columnGap: COUNT_GAP },
                ]}
              >
                {judged ? (
                  <Text role="caption" tone="secondary" style={styles.evaluation}>
                    {verdict?.change.label ?? ''}
                  </Text>
                ) : null}
                {shareSlot ? (
                  <ShareCell
                    bar={styles.compact ? undefined : bar}
                    text={shareCell?.shows}
                    countWidth={countWidth}
                    tip={shareTip}
                    styles={styles}
                  />
                ) : null}
              </View>
              {/* A compact row draws its bar under its numbers, and only to compare. */}
              {styles.compact && compared ? bar : null}
            </View>
          ) : null}
          {markSlot ? <MarkSlot mark={mark} /> : null}
        </View>
        {caption ? <View style={styles.under}>{caption}</View> : null}
        {loading ? (
          // Silk's track is full width, so the insets go on a view around it.
          <View style={styles.sweep}>
            <Progress size="sm" tone="accent" label={LOADING.detail} />
          </View>
        ) : null}
        {hintText}
      </Pressable>
      {odds ? (
        <>
          {/* More of the row's button, for a pointer alone: beside its toggle, a press does what the row does. */}
          <Pressable accessible={false} tabIndex={-1} {...press} style={styles.foot}>
            {footLines}
          </Pressable>
          {opened ? (
            <View style={styles.foot}>
              <TrapsOpened odds={odds} words={words} />
            </View>
          ) : null}
        </>
      ) : null}
      {explained.length ? (
        <Tooltip.Root open={explaining} onOpenChange={setExplaining} anchor={row}>
          <Tooltip.Content side="bottom">
            <Explanations parts={explained} />
          </Tooltip.Content>
        </Tooltip.Root>
      ) : null}
    </View>
  );
}

/** A part of a row: what it draws, and what it says of it. */
interface RowPart {
  readonly key: string;
  /** As the row draws it: a badge or icon, or its words as a string. */
  readonly shows: ReactNode;
  /** What it means, in a tooltip. */
  readonly tip?: string;
  /** What the row's label says of it. Where that is all the `tip` says, make them equal, so the row's hint doesn't repeat it. */
  readonly spoken?: string;
}

/** A part that explains itself. */
type ExplainedPart = RowPart & { readonly tip: string };
const isExplained = (part: RowPart): part is ExplainedPart => !!part.tip;

/**
 * A row's parts: those `beside` its move, in the order drawn, the `guides` it
 * names after them (`guidesPart`), the `caption`
 * of its opportunity's step with the mark `after` it and the learner's
 * `odds` it opens to, or else where it `leads`, whether it is a person's
 * `habit`, its share and its progress mark. From that one list, what screen
 * readers hear (its `label`, then its `hint`) and what its tooltip for
 * keyboard focus explains (`explained`).
 */
function describeRow(facts: RowFacts) {
  const { candidate, step, words, mark, share, compared, shareTip, leadsTo, playable, styles } =
    facts;
  const beside = partsBeside(facts);
  const guides = guidesPart(facts);
  const stepped = step && stepCaption(step, words, styles.compact);
  const caption = stepped ? { key: 'step', shows: stepped, spoken: stepped } : undefined;
  // The step says more than where the move leads, so it takes its place.
  const leads = !caption && leadsTo ? { key: 'leads', shows: leadsTo, spoken: leadsTo } : undefined;
  const odds = oddsOf(step);
  const after = afterStep(step, words, styles.badgeSize - 2, stepTone(candidate));
  const habit = habitPart(facts);
  const shareCell =
    share === undefined
      ? undefined
      : {
          key: 'share',
          shows: playedText(facts, compared),
          tip: shareTip,
          // The tooltip says it all where the list compares.
          spoken: compared
            ? shareTip
            : facts.guessed
              ? `likely ${chanceText(share)} of the time`
              : `played in ${spokenGames(facts)}`,
        };
  const parts: readonly RowPart[] = [
    ...beside,
    guides,
    caption,
    leads,
    after,
    habit,
    shareCell,
    // Drawn in a column of its own, kept where another row has a mark (`MarkSlot`).
    mark && { key: 'mark', shows: null, spoken: SPOKEN_MARKS[mark] },
  ].filter((part) => !!part);
  const explained = parts.filter(isExplained);
  return {
    beside,
    guides,
    caption,
    leads,
    odds,
    after,
    habit,
    shareCell,
    explained,
    label: [candidate.san, ...parts.map(({ spoken }) => spoken)].filter(Boolean).join(', '),
    // What a press does first.
    hint: sentences([
      playable ? 'Plays this move' : 'Shows this move on the board',
      ...explained.filter(({ tip, spoken }) => tip !== spoken).map(({ tip }) => tip),
    ]),
  };
}

/** The guides a row names, of the several at its position, and what the other side's say of its move. */
function guidesPart({ named = [], facing }: RowFacts) {
  if (!named.length && !facing) return undefined;
  const titles = [named.join(', '), facing].filter(Boolean).join(' · ');
  return {
    key: 'guides',
    shows: (
      <Text role="caption" tone="secondary" style={STATIC.shrinks}>
        {titles}
      </Text>
    ),
    spoken: titles,
  };
}

type StepTone = 'success' | 'secondary';
/** The color of what `candidate`'s step says: dimmed with a reply the person played against never plays. */
const stepTone = (candidate: Candidate): StepTone =>
  neverPlayed(candidate) ? 'secondary' : 'success';

/** How often the opponent falls into a trap after `step`'s move, where games are counted (`withOdds`). */
const oddsOf = (step: TrapStep | undefined) => (step && isWayToTrap(step) ? step.odds : undefined);

/**
 * What a row says of a move that is no habit of the person's: one they played
 * once, which they may not repeat, or never; or, of a guessed one, that it is.
 * With nobody played against, a saved guide's reply played once says so
 * whatever source the list's shares come from.
 * A compact row leaves never to its count. A row of Stockfish's says neither.
 */
function habitPart({ candidate, compared, step, guessedFrom, styles, ...played }: RowFacts) {
  if (guessedFrom) {
    const { text, short } = GUESSED_HABIT[guessedFrom.from];
    const shows = styles.compact ? short : text;
    return { key: 'habit', icon: HABIT_ICON, shows, spoken: text, tip: guessedFrom.tip };
  }
  const reply = !compared && step?.kind === 'reply' ? replyShare(candidate, step.among) : undefined;
  if (playedOnce(played) || (reply && playedOnce(reply))) {
    const { text, tip } = PLAYED_ONCE;
    return { key: 'habit', icon: DOUBT_ICON, shows: text, spoken: text, tip };
  }
  if (!neverPlayed(candidate) || styles.compact) return undefined;
  // Its count says it to a screen reader.
  return { key: 'habit', shows: 'Never played it', spoken: undefined, tip: undefined };
}

/** A row's `habitPart`: what its `icon` marks stands out. */
function HabitNote({
  shows,
  icon,
  size,
}: {
  readonly shows: string;
  readonly icon?: ComponentProps<typeof Icon>['name'];
  readonly size: number;
}) {
  const { color } = useTheme().theme.semantic;
  if (!icon) {
    return (
      <Text role="caption" tone="secondary" numberOfLines={1}>
        {shows}
      </Text>
    );
  }
  return (
    <>
      <Icon name={icon} size={size} color={color.tones.accent.text} />
      <Text
        role="caption"
        numberOfLines={1}
        style={[STATIC.gap, STATIC.shrinks, { color: color.tones.accent.text }, TIPPED_TEXT]}
      >
        <Span>{shows}</Span>
      </Text>
    </>
  );
}

/**
 * The mark after `step`'s caption: how often the opponent then falls into a
 * trap, in doubt where that rests on a move played once, or where no games
 * are counted, a check once the learner's next move sets one. `inRow` is how
 * the row draws it, a chance underlined as words that open a tip.
 */
function afterStep(step: TrapStep | undefined, words: TrapWords, size: number, tone: StepTone) {
  const odds = oddsOf(step);
  if (odds) {
    const { chance, once } = odds;
    const mark = { chance, once, size, tone };
    const often = `${step?.kind === 'enters' ? words.trappedIn : 'in'} ${chanceText(chance)} of games`;
    return {
      key: 'after',
      shows: <TrappedMark {...mark} />,
      inRow: <TrappedMark {...mark} tipped />,
      tip: once ? `${PLAYED_ONCE.chanceTip}. ${words.trapped}` : words.trapped,
      spoken: once ? spokenOnce(often) : often,
    };
  }
  if (step?.kind !== 'leads' || !step.next) return undefined;
  // Its caption says the set-up is done.
  const check = <SetUpDone size={size} />;
  return { key: 'after', shows: check, inRow: check, tip: words.next, spoken: undefined };
}

/** What a row draws after its move, in order. */
function partsBeside({
  candidate: { move },
  book,
  judged,
  verdict,
  topEngine,
  opportunity,
  step,
  words,
  playedTip,
  styles,
}: RowFacts): RowPart[] {
  const reply = step?.kind === 'reply' ? step : undefined;
  const mates = (step?.kind === 'reply' || step?.kind === 'answer') && step.mates;
  // The row's # says more than any cost. Said in the badge's tooltip, not on
  // the row, whose numbers are pawns and shares; unjudged, only in the label.
  const cost = opportunity && !mates ? mistakeCost(reply, verdict) : undefined;
  const costWords = cost && costTip(cost);
  // Stockfish's top move beside the guide's is always its best, so its tip says why it is listed.
  const says = verdict && verdictText(verdict);
  return [
    book && {
      key: 'book',
      shows: <QualityBadge quality={book} size={styles.badgeSize} />,
      tip: qualityTip(book),
      spoken: qualityLooks[book].name,
    },
    // Always there: with no verdict, its label still says a top move or a cost.
    {
      key: 'verdict',
      shows: verdict ? (
        <QualityBadge quality={verdict.quality} size={styles.badgeSize} />
      ) : judged ? (
        // Its room while Stockfish judges the move, so the badge landing moves nothing.
        <View style={styles.badgeRoom} />
      ) : null,
      tip: verdict && sentences([topEngine ? TOP_ENGINE.tip : says, costWords]),
      spoken: sentences([topEngine ? TOP_ENGINE.label : says, costWords]),
    },
    // Muted, not a check: the move played may be any move, the guide's or not.
    playedTip && {
      key: 'played',
      shows: <InfoMark name="location-outline" size={14} />,
      tip: playedTip,
      spoken: playedTip,
    },
    mates && {
      key: 'mates',
      shows: (
        <Text role="caption" tone="danger" style={styles.mate}>
          {MATE_MARK}
        </Text>
      ),
      tip: words.mates,
      spoken: words.mates,
    },
    reply?.best && {
      key: 'defence',
      shows: <DefenceMark />,
      tip: BEST_DEFENCE.tip,
      spoken: BEST_DEFENCE.tip,
    },
    move.risk && {
      key: 'risk',
      shows: (
        <Text role="caption" tone="secondary" style={styles.risk}>
          {move.risk}
        </Text>
      ),
      spoken: move.risk,
    },
  ].filter((part) => !!part);
}

/** `parts` as a row draws them after its move, each with its tip on a resting mouse or a tap. */
function PartsBeside({ parts }: { readonly parts: readonly RowPart[] }) {
  return parts.map(({ key, shows, tip }) => (
    <MaybeTip key={key} tip={tip}>
      {shows}
    </MaybeTip>
  ));
}

function DefenceMark() {
  const { color } = useTheme().theme.semantic;
  return <Icon name={BEST_DEFENCE.icon} size={14} color={color.tones.accent.text} />;
}

/** The learner's next move sets a trap: a check, where no games are counted. */
function SetUpDone({ size }: { readonly size: number }) {
  return (
    <>
      <InfoMark name={SET_UP.icon} size={size} />
      <InfoMark name={SET_UP.doneIcon} size={size} style={STATIC.gap} />
    </>
  );
}

/** How often the opponent falls into a trap once a row's move is played. `tipped` marks it as words that open a tip, as it is in the row. */
function TrappedMark({
  chance,
  once,
  size,
  tone,
  tipped = false,
}: Pick<TrapOdds, 'chance' | 'once'> & {
  readonly size: number;
  readonly tone: StepTone;
  readonly tipped?: boolean;
}) {
  return (
    <>
      <InfoMark name={TRAPPED_ICON} size={size} />
      <Text role="caption" tone={tone} style={[STATIC.chance, tipped && TIPPED_TEXT]}>
        <Span>{chanceText(chance)}</Span>
      </Text>
      {once ? <DoubtIcon size={size} style={STATIC.gap} /> : null}
    </>
  );
}

/** A row's caption as the button that opens its traps (`TrapsOpened`), the last stop of the row for Tab. */
function TrapsToggle({
  label,
  open,
  onOpen,
  onFocus,
  onTabOut,
  tone,
  children,
}: {
  readonly label: string | undefined;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly onFocus: () => void;
  readonly onTabOut: (() => void) | undefined;
  readonly tone: StepTone;
  readonly children: ReactNode;
}) {
  const { color } = useTheme().theme.semantic;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...a11yState({ expanded: open })}
      onPress={() => onOpen(!open)}
      onFocus={onFocus}
      onKeyDown={tabOut(onTabOut)}
      style={STATIC.toggle}
    >
      {children}
      <Icon
        name="chevron-forward"
        size={CHEVRON}
        color={tone === 'success' ? color.tones.success.text : color.textSecondary}
        style={open && STATIC.chevronOpen}
      />
    </Pressable>
  );
}

/** The most an opened row names of each: the traps of an option on its own, and beside others, the replies and the options after one. */
const NAMED = { alone: 5, beside: 2, replies: 3, options: 3 };

/**
 * An opened row's traps, by the learner's next move: each a heading, how
 * often it traps the opponent, as a number and a bar, and the traps that
 * adds up from, best first. Where the best move depends on the opponent's
 * reply, they are grouped by it, each counted from there on. Of those that
 * rest on a move played once, only the outermost is marked: the row's own
 * mark, a reply's or a heading's covers all under it.
 */
function TrapsOpened({ odds, words }: { readonly odds: TrapOdds; readonly words: TrapWords }) {
  const { next, branches, more } = odds;
  if (!branches.length) {
    return (
      <View style={STATIC.opened}>
        <View>
          {next ? <OptionHead move={next} chance={odds.chance} words={words} /> : null}
          <NamedTraps traps={odds.traps} most={NAMED.alone} covered={odds.once} />
        </View>
      </View>
    );
  }
  const shown = branches.slice(0, NAMED.replies);
  return (
    <View style={STATIC.opened}>
      {shown.map(({ reply, options }) => {
        const covered = odds.once || (reply && playedOnce(reply));
        return (
          <View key={reply?.move ?? ''} style={STATIC.branch}>
            {reply ? (
              <View style={STATIC.reply}>
                <Text role="caption" tone="secondary" style={STATIC.shrinks}>
                  <Notation>{words.after(reply)}</Notation>
                </Text>
                {odds.once ? null : <OnceMark played={reply} />}
              </View>
            ) : null}
            {options.slice(0, NAMED.options).map((option) => (
              <View key={option.move ?? ''} style={reply && STATIC.trap}>
                <OptionHead {...option} once={!covered && option.once} words={words} />
                <NamedTraps
                  traps={option.traps}
                  most={NAMED.beside}
                  covered={covered || option.once}
                />
              </View>
            ))}
            <More count={options.length - NAMED.options} one="move" many="moves" />
          </View>
        );
      })}
      <More count={branches.length - shown.length + more} one="reply" many="replies" />
    </View>
  );
}

/** How many replies, or moves of the learner's, an opened row leaves out, if any. */
function More({
  count,
  one,
  many,
}: {
  readonly count: number;
  readonly one: string;
  readonly many: string;
}) {
  if (count <= 0) return null;
  return (
    <Text role="caption" tone="secondary">
      {`${count} more ${count === 1 ? one : many}`}
    </Text>
  );
}

/** An option's heading, over a bar of how often it traps the opponent. */
function OptionHead({
  move,
  chance,
  once,
  words,
}: Omit<OptionFacts, 'label'> &
  Pick<TrapOption, 'move'> & {
    readonly words: TrapWords;
  }) {
  return (
    <>
      <OptionLine label={words.option(move)} chance={chance} once={once} head />
      <Progress size="sm" tone="success" value={chance} max={1} aria-hidden />
    </>
  );
}

/** The `most` likeliest of `traps`, a line each, and the rest in one: none marked where a mark above them has them `covered`. */
function NamedTraps({
  traps,
  most,
  covered,
}: {
  readonly traps: readonly TrapChance[];
  readonly most: number;
  readonly covered?: boolean;
}) {
  return namedTraps(traps, most).map(({ name, chance, once }) => (
    <OptionLine key={name} label={name} chance={chance} once={!covered && once} />
  ));
}

/** `traps`, likeliest first, those past `most` summed into one ("3 more"), `once` where each of them is. */
function namedTraps(traps: readonly TrapChance[], most: number): readonly TrapChance[] {
  // One left over would take the line its count does.
  if (traps.length <= most + 1) return traps;
  const rest = traps.slice(most);
  const chance = rest.reduce((sum, trap) => sum + trap.chance, 0);
  const once = rest.every((trap) => trap.once) || undefined;
  return [...traps.slice(0, most), { name: `${rest.length} more`, chance, once }];
}

interface OptionFacts {
  readonly label: string;
  readonly chance: number;
  /** Marks the chance as resting on a move played once (`Trapped.once`). */
  readonly once?: boolean;
}

/** An option's heading (`head`) or one of its traps, with its chance at the line's end. */
function OptionLine({
  label,
  chance,
  once,
  head = false,
}: OptionFacts & { readonly head?: boolean }) {
  const tone = head ? 'primary' : 'secondary';
  return (
    <View style={[STATIC.option, !head && STATIC.trap]}>
      <Text role="caption" tone={tone} style={STATIC.optionLabel}>
        <Notation>{label}</Notation>
      </Text>
      {once ? <DoubtMark tip={PLAYED_ONCE.chanceTip} /> : null}
      <Text role="caption" tone={tone} style={STATIC.optionChance}>
        {chanceText(chance)}
      </Text>
    </View>
  );
}

/**
 * A row's explanations in one tooltip, for keyboard focus: each under the
 * part of the row it explains, set apart by a rule.
 */
function Explanations({ parts }: { readonly parts: readonly ExplainedPart[] }) {
  const { theme } = useTheme();
  return (
    <View style={STATIC.explanations}>
      {parts.map(({ key, shows, tip }, index) => (
        <View
          key={key}
          style={[
            STATIC.explanation,
            index > 0 && [STATIC.ruled, { borderTopColor: theme.semantic.color.borderSubtle }],
          ]}
        >
          {/* A badge or icon is a view, laid out in a row; only words go in a line of text. */}
          <View style={STATIC.about}>
            {typeof shows === 'string' ? (
              <Text role="label">
                <Notation>{shows}</Notation>
              </Text>
            ) : (
              shows
            )}
          </View>
          <Text role="caption">
            <Notation>{tip}</Notation>
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * A row's share of the games: its `bar`, unless the row draws that elsewhere,
 * and the `text` of it, with `tip` saying whose games it counts. Without a share
 * it is empty, keeping the room a share takes so the list's columns line up.
 */
function ShareCell({
  bar,
  text = '',
  countWidth,
  tip,
  styles,
}: {
  readonly bar?: ReactNode;
  readonly text?: string;
  readonly tip?: string;
  /**
   * The width a count is given, so that they line up. A compact row's grows where there is room,
   * and so does the web's, whose text doesn't shrink.
   */
  readonly countWidth?: number;
  readonly styles: Styles;
}) {
  return (
    <View style={styles.share}>
      {bar}
      <MaybeTip tip={tip} style={STATIC.tipped}>
        {/* Marked where a tap explains it; in a span, as TIPPED_TEXT asks. */}
        <Text
          role="caption"
          tone="secondary"
          style={[
            styles.percent,
            countWidth !== undefined &&
              (styles.compact || NARROW_CSS_LOADS
                ? { minWidth: countWidth }
                : { width: countWidth }),
            tip && TIPPED_TEXT,
          ]}
          {...(countWidth !== undefined && COUNT_TO_LINE)}
        >
          <Span>{text}</Span>
        </Text>
      </MaybeTip>
    </View>
  );
}

/**
 * What the other side's mistake gives away, in percent: the guide's measure,
 * else once Stockfish has judged it to give away anything (a move it rates
 * best costs nothing to show).
 */
function mistakeCost(
  reply: Extract<TrapStep, { kind: 'reply' }> | undefined,
  verdict: EngineVerdict | undefined,
) {
  return reply?.cost !== undefined ? lostPercent(reply.cost) : verdict && lostPercent(verdict.loss);
}

/**
 * What a move does for an opportunity, under its row: on the way to a trap,
 * "Traps them, with ...Bc5" (`compact`, "Traps with ...Bc5"), the learner's next move for it where one serves
 * every reply; where no games are counted, "Leads to" the trap (by its
 * set-up's name, where it has one) or "You set X next" where the learner's
 * next move sets it; "sets the trap"; after a reply, the learner's answer ("Then Nxe4!" after a mistake);
 * the answer "punishes Bg5", or "keeps the trap" after a move that wasn't one.
 */
function stepCaption(step: TrapStep, words: TrapWords, compact: boolean): string | undefined {
  switch (step.kind) {
    case 'leads':
      if (step.odds) return words.traps(step.odds.next, compact);
      return step.next
        ? words.setsNext(step.name ?? 'a trap')
        : `Leads to ${step.name ?? 'a trap'}`;
    case 'enters':
      return 'Sets the trap';
    case 'reply':
      return step.answer && `Then ${step.answer.san}${step.cost === undefined ? '' : '!'}`;
    case 'answer':
      return step.punishes ? `Punishes ${step.punishes.san}` : 'Keeps the trap';
  }
}

/** `parts` that are there, as one run of sentences: "Plays this move. Leads to …". */
const sentences = (parts: readonly (string | false | undefined)[]) =>
  parts
    .filter((part): part is string => !!part)
    .map((part) => part.replace(/\.$/, ''))
    .join('. ') || undefined;

/** What an opportunity's cost means, in its tooltip and its row's label. */
const costTip = (cost: string) =>
  `An opportunity: this mistake gives away ${cost} of the winning chances`;

/** What a row of Stockfish's among the guide's says in place of its verdict (always its best). */
const TOP_ENGINE = {
  tip: "Top engine move: Stockfish's best reply here, not one the guide teaches",
  label: 'top engine move',
};

/** Under a finger, makes a caption line as tall as a compact row's least (`COMPACT`): a full target would double the row. */
const TOGGLE_PADDING = touchPadding(2 * lineHeightOf('caption'));

const STATIC = StyleSheet.create({
  // Around a share's or a chance's number, or a caption, as wide as it needs.
  tipped: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  chance: { fontFamily: fonts.mono, marginLeft: 2 },
  gap: { marginLeft: 2 },
  shrinks: { flexShrink: 1 },
  wraps: { flexWrap: 'wrap', rowGap: 0 },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 1,
    // Rounded for its focus ring.
    borderRadius: 4,
    paddingVertical: TOGGLE_PADDING,
  },
  // The chance beside a toggle, as tall for a finger. Always whole: the toggle's words give it room.
  besideToggle: { flexDirection: 'row', alignItems: 'center', paddingVertical: TOGGLE_PADDING },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  opened: { gap: 8, paddingBottom: 4 },
  branch: { gap: 4 },
  option: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  trap: { paddingLeft: 10, paddingTop: 2 },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  optionLabel: { flex: 1 },
  optionChance: { fontFamily: fonts.mono },
  explanations: { gap: 6 },
  explanation: { gap: 2 },
  ruled: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  // What a part explains, as the row shows it: an icon beside its number.
  about: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});

const CHEVRON = 12;

/** A share's least width, which holds 100% in caption text: larger text widens it. */
const SHARE_WIDTH = 32;
/**
 * A compact row's least widths: a share's three characters ("63%", "<1%") and
 * a score's four ("−0.4"); a longer one ("100%") widens only its own row.
 */
const COMPACT_SHARE = monoWidth('caption', 3);
const COMPACT_SCORE = monoWidth('caption', 4);
/** An evaluation's least width, which holds its longest label (as −9.9 or −M12) in caption text. */
const EVALUATION_WIDTH = 44;

/**
 * A move on one line, whose text shrinks when its row has too little room for
 * it, rather than push a badge over the share or break. Off the web only: the
 * web's text doesn't scale with the system's, so its rows have room.
 */
const SHRINK_TO_LINE = NARROW_CSS_LOADS
  ? {}
  : ({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.55 } as const);

/**
 * The same for a person's count, which may shrink further: a row keeps it only
 * the room it takes at normal text size, and Android's largest text is twice
 * that, so it must fit at half its size, and a little under for rounding.
 */
const COUNT_TO_LINE = NARROW_CSS_LOADS ? {} : { ...SHRINK_TO_LINE, minimumFontScale: 0.45 };

/** A comfortable row's bar, and where a tick compares it, wide enough to tell the two apart. */
const BAR = 52;
const COMPARED_BAR = 84;

/** Space between a compact row's score and a person's count. */
const COUNT_GAP = 8;

/** Space over a guide's name, and over the rule between two guides' rows. */
const GUIDE_GAP = 11;
const DIVIDER_GAP = 6;

/** Space between a row's move and its badge. */
const TITLE_GAP = 8;

/** What sizes a density's rows. */
interface Metrics {
  /** Space at each end of a row, and between its parts. */
  readonly inset: number;
  readonly gap: number;
  readonly dot: number;
  /** The notation's size. */
  readonly san: number;
  /** A badge's size (the book's, Stockfish's), about the height of the notation's capitals. */
  readonly badge: number;
  readonly row: ViewStyle;
}

/** A density's styles, from its row's sizes, with its badges' size, which they take as a number. */
function rowStyles({ inset, gap, dot, san, badge, row }: Metrics, compact: boolean) {
  const sheet = StyleSheet.create({
    // A row's line: its dot, move and numbers, over its caption (`under`).
    row: { justifyContent: 'center', gap: 1, paddingHorizontal: inset, outlineOffset: -2, ...row },
    // Around a row, its second line and what opens under that (each a `foot`), which line up with its move.
    box: { borderRadius: row.borderRadius },
    rowOverFoot: { paddingBottom: 0, minHeight: 0 },
    foot: {
      paddingLeft: inset + dot + gap,
      paddingRight: inset,
      paddingTop: 1,
      paddingBottom: row.paddingVertical,
    },
    line: { flexDirection: 'row', alignItems: 'center', gap },
    dot: { width: dot, height: dot, borderRadius: dot / 2 },
    badgeRoom: { width: badge, height: badge },
    // Along the row's foot, over its padding, so the rows keep their places.
    sweep: { position: 'absolute', left: inset, right: inset, bottom: 0 },
    // A guide's name over its rows lines up with their dots.
    guide: { paddingTop: GUIDE_GAP, paddingHorizontal: inset },
    // Text lines up with the rows' moves, past the dot and its gap.
    toggle: { paddingLeft: inset + dot + gap },
    // Off the web, too long a move shrinks to its line (`SHRINK_TO_LINE`) rather than push its badge over the share.
    san: { fontFamily: fonts.mono, fontSize: san, flexShrink: 1 },
    // A row's caption lines up with its move, and runs on under its numbers.
    under: { paddingLeft: dot + gap },
    // A compact row's numbers, over the bar where one compares them. Where the move needs their
    // room, they give it first, but never narrower than the wider of them, a score or a person's count.
    numbersOverBar: { flexShrink: 100, minWidth: COMPACT_SCORE },
    // A compact row's numbers sit side by side as columns; narrowed
    // (`numbersOverBar`), the share goes over the score (`wrap-reverse`).
    numbers: compact
      ? {
          flexDirection: 'row',
          flexWrap: 'wrap-reverse',
          justifyContent: 'flex-end',
          // Half the row's gap: a right-aligned number rarely fills its width.
          columnGap: gap / 2,
        }
      : { flexDirection: 'row', alignItems: 'center', gap },
    percent: {
      minWidth: compact ? COMPACT_SHARE : SHARE_WIDTH,
      textAlign: 'right',
      fontFamily: fonts.mono,
    },
    // A line high while it waits, so a row keeps its height as the score lands.
    evaluation: {
      minWidth: compact ? COMPACT_SCORE : EVALUATION_WIDTH,
      minHeight: lineHeightOf('caption'),
      textAlign: 'right',
      fontFamily: fonts.mono,
    },
  });
  return { ...SAME, ...sheet, badgeSize: badge, compact };
}

/** What a row looks like at either density. */
const SAME = StyleSheet.create({
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 6,
  },
  list: { overflow: 'hidden', paddingVertical: 4 },
  divided: { marginTop: DIVIDER_GAP, borderTopWidth: StyleSheet.hairlineWidth },
  move: { flexGrow: 1, flexShrink: 1 },
  title: { flexDirection: 'row', alignItems: 'center', gap: TITLE_GAP },
  risk: { textTransform: 'capitalize' },
  mate: { fontFamily: fonts.mono, fontWeight: '600' },
  // A step's caption shrinks only when it alone overflows its line: the mark after it wraps
  // under it first, except beside a toggle.
  step: { flexShrink: 1 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

type Styles = ReturnType<typeof rowStyles>;

const COMFORTABLE = rowStyles(
  {
    inset: 14,
    gap: 12,
    dot: 10,
    san: 17,
    badge: 16,
    row: { paddingVertical: 8 },
  },
  false,
);

/** Space at each end of a compact row: a phone's layout pulls its pane into the page's margin by it. */
export const COMPACT_INSET = 8;

/**
 * A comfortable list's least height that still shows `rows` of its rows (at
 * most as many as it draws): its heading and two-line rows as measured on the
 * web, the guides' names over them, and the fade at a scroll's foot.
 */
export function comfortableFloor(list: Omit<Props, 'density'>, rows: number) {
  const shown = shownRows(list).slice(0, rows);
  const heads = shown.flatMap((row, n) => (startsGroup(shown[n - 1], row) ? [n] : []));
  return (
    36 +
    shown.length * 59 +
    heads.length * (GUIDE_GAP + lineHeightOf('bodySm')) +
    // A head at the list's top has no rule over it.
    heads.filter((n) => n > 0).length * DIVIDER_GAP +
    NARROW_PX.fade
  );
}

/** A phone's rows: a short line each, as tall as a thumb can still pick out. */
const COMPACT = rowStyles(
  {
    inset: COMPACT_INSET,
    gap: 8,
    dot: 8,
    san: 16,
    badge: 14,
    row: { minHeight: 32, paddingVertical: 2, borderRadius: 10 },
  },
  true,
);
