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
  type ComponentRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useRef,
  useState,
} from 'react';
import { Text as Span, StyleSheet, View, type ViewStyle } from 'react-native';

import { candidateTone } from '@/lesson/drawings';
import { shownRows } from '@/lesson/guidance';
import type { PositionKey, Uci } from '@/lesson/lesson';
import type { TrapStep } from '@/lesson/opportunityGuide';
import { bookLabel, type Candidate, type LiveShares, replyShare, rowShare } from '@/lesson/select';
import { sourceShares } from '@/opportunity/saved';
import { hovers, keyboardFocused } from '@/board/pointer';
import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { Notation } from '@/components/Notation';
import { chanceText, type EngineVerdict, lostPercent, shareText } from '@/analysis/quality';
import { QualityBadge, qualityTip, TippedBadge, verdictText } from '@/components/QualityBadge';
import { useSpokenHint } from '@/components/SpokenHint';
import { HeadingTip, InfoMark, Tip, TIPPED_TEXT } from '@/components/Tip';
import type { Mark } from '@/progress/progress';
import { NARROW_CSS_LOADS, NARROW_PX, spokenOnly } from '@/theme/narrow';
import { type Density, useFontScale } from '@/theme/Narrow';
import { FIGURINE_ADVANCE, fonts, lineHeightOf, MONO_ADVANCE, monoWidth } from '@/theme/theme';
import { toneColors } from '@/theme/drawingTones';
import { qualityLooks } from '@/theme/moveQuality';
import { listed } from '@/words';

import { BEST_DEFENCE, MATE_MARK, SET_UP, spokenSetUpAfter } from './OpportunityMeters';
import { MARK_SIZE, MarkLegend, MarkSlot, SPOKEN_MARKS } from './ProgressMark';
import { LOADING } from './status';
import { Icon } from '@/components/Icon';

interface Props {
  /** The list's heading: what moves these are, and whose unless `owner` says. */
  readonly heading: string;
  /** Whose games the rows' shares count (`shareSource`), said in a tooltip on the heading, or compact on each share. */
  readonly shareTip?: string;
  /** Whose replies an opened guide's shares count where not the lesson's (a saved or found set-up's): its reply rows' tip in place of `shareTip`. */
  readonly replyShareTip?: string;
  /** Whose moves these are, before `heading`. */
  readonly owner?: string;
  /** The position whose moves these are: another position's moves are another list */
  readonly position: PositionKey;
  readonly candidates: readonly Candidate[];
  /**
   * Stockfish's best move, listed after the guide's candidates and marked as
   * the top engine move, for when the guide doesn't list it.
   */
  readonly engineBest?: Candidate;
  /**
   * Stockfish's verdict on each row, by move, from its latest search: a badge after its
   * move, whose tooltip says the verdict, and the change for the learner in pawns at
   * the row's end. Given, even empty, where Stockfish judges the list's moves.
   */
  readonly verdicts?: ReadonlyMap<Uci, EngineVerdict>;
  /**
   * The rows to point out as opportunities (`Guidance.opportunities`): a dot
   * in the danger tone, and the cost in its badge's tooltip once Stockfish
   * has judged the move.
   */
  readonly opportunities?: ReadonlySet<Uci>;
  /**
   * What each row's move does for an opportunity (`TrapStep`): on the way to
   * a trap, with the chance of getting there; the move that sets it up, or
   * the answer that punishes the mistake; inside an opened guide, also each
   * reply's share, its cost and the answer after it, and the best defence.
   */
  readonly steps?: ReadonlyMap<Uci, TrapStep>;
  /**
   * The moves that serve an opportunity that no other row lists
   * (`Guidance.stepRows`), after them: hollow dots, since the board draws no
   * arrow for them at rest.
   */
  readonly stepRows?: readonly Candidate[];
  /** Rare candidates, listed after the others while `rareShown`. */
  readonly rare: readonly Candidate[];
  /** The shares asked for at the position for rows the guide doesn't count (`rowShare`). */
  readonly live?: LiveShares;
  readonly rareShown: boolean;
  /** The learner shows or hides the rare rows. */
  readonly onShowRare: (shown: boolean) => void;
  /** The candidate the board draws as the main one (see `candidateDrawings`). */
  readonly main?: Candidate;
  /** The row previewed, whether its row is pointed at or its piece dragged onto its square. */
  readonly pointed?: Uci;
  /** The row whose move picked the lesson loading, which shows the wait. */
  readonly loadingMove?: Uci;
  /** The row of the move a reviewed game played here: a check. */
  readonly played?: Uci;
  /** Each row's progress mark, by its move (`rowMarks`). */
  readonly marks: ReadonlyMap<Uci, Mark>;
  /** Where each move leads, when it enters another variation. */
  readonly leadsTo: (candidate: Candidate) => string | undefined;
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
   * Each row says where it leads at any density. A compact list's rows
   * otherwise leave it to the idea card, which names it for the row pointed
   * at: set it where nothing does, or where the list is about where each
   * move leads.
   */
  readonly leadsAlways: boolean;
  /**
   * `compact`, a phone's pane: the rows alone, each on a short line, which
   * the layout scrolls. `comfortable`, a wide panel: a heading with a key to
   * the marks, over the rows on a card, each with its share drawn as a bar.
   */
  readonly density: Density;
}

/**
 * A list of moves at the position on the board, one row each, in one of two
 * kinds:
 * - The guide's moves, most played first, each with its share of the games
 *   and Stockfish's verdict on it (`verdicts`) once it has one.
 *   Stockfish's best follows them when the guide lacks it (`engineBest`),
 *   its verdict's star saying it is the top engine move. Rare rows come
 *   after it, when the learner asks for them.
 * - Past the guide's moves, Stockfish's top moves, best first, each with its
 *   verdict and no share.
 *
 * Either kind lists after its rows the moves that serve an opportunity and
 * that no row lists (`stepRows`), and every row whose move serves one says
 * how under it (`steps`): leads to a trap (with the chance of getting there,
 * where counted), sets it, or punishes the mistake.
 * An opened guide's replies always show their share, the chance the
 * opponent plays them. Where Stockfish judges the list (`verdicts`), every
 * row says in pawns how its move changes the position, empty until
 * Stockfish has judged it.
 * A mistake's cost in winning chances is said in its badge's tooltip, so
 * the row's numbers are only pawns and shares; until Stockfish has judged
 * the move, only its label says it.
 *
 * Pointing at a row previews its move on the board; pressing it plays the
 * move when it's the learner's to play. Each row's dot matches its arrow on
 * the board; the dot of a row the board draws no arrow for is hollow: a rare
 * row's, an opportunity's added row, or one of Stockfish's top moves but its
 * best. A row's progress mark ends it, and a comfortable list's key beside
 * the heading names the marks it shows (a compact one's rows still say
 * theirs to screen readers).
 */
export function CandidateList({
  heading,
  shareTip,
  replyShareTip,
  owner,
  position,
  candidates,
  engineBest,
  verdicts,
  opportunities,
  steps,
  stepRows = [],
  rare,
  rareShown,
  live,
  onShowRare,
  main,
  pointed,
  loadingMove,
  played,
  marks,
  leadsTo,
  playable,
  onPlay,
  onPoint,
  onTabOut,
  leadsAlways,
  density,
}: Props) {
  const rows = shownRows({ candidates, engineBest, stepRows, rare, rareShown });
  // The guide's rows shown, whose shares are of the games at the position.
  const guideCount = candidates.length + (rareShown ? rare.length : 0);
  const shares = rows.map((row) => rowShare(row, live));
  const sharedRows = shares.filter(({ share }) => share !== undefined).length;
  // Rows' shares show where they offer a choice: the guide's more than one row, or more than one row with a share.
  const listShares = (guideCount > 1 && sharedRows > 0) || sharedRows > 1;
  // An opened guide's reply shows its share wherever it is listed (how likely the trap is), over a
  // share asked for live, as the guide says it. Each share's tip names whose games it counts.
  const rowShares = rows.map(({ move }, n) => {
    const { share, from } = shares[n];
    const reply = replyShare(steps?.get(move.uci));
    const replyFirst = from !== undefined && reply !== undefined;
    if (listShares && share !== undefined && !replyFirst) {
      return { share, tip: from ? sourceShares(from) : shareTip, own: true };
    }
    const tip = reply === undefined ? undefined : (replyShareTip ?? shareTip);
    return { share: reply, tip, own: false };
  });
  const firstShare = rowShares.findIndex(({ share }) => share !== undefined);
  // The heading names the source of the first row's own share where those show, passing over
  // a trap reply's share, whose row says its own; else the top share's.
  const headingTip = (rowShares.find(({ own }) => own) ?? rowShares[firstShare])?.tip;
  // Every row's score shows where Stockfish judges the list (`verdicts` given, even empty);
  // empty where it hasn't judged the move yet, so the column keeps its room.
  const evaluation = ({ move }: Candidate) => verdicts?.get(move.uci)?.change.label ?? '';
  const shownMarks = new Set(
    rows.map(({ move }) => marks.get(move.uci)).filter((mark) => mark !== undefined),
  );
  const compact = density === 'compact';
  // Each source's tip once, on its first share: on every row it would repeat to screen
  // readers. A comfortable list's heading already says its own (a compact one has none).
  const rowTip = (index: number) => {
    const { tip } = rowShares[index];
    const first = rowShares.findIndex((row) => row.tip === tip) === index;
    return first && (compact || tip !== headingTip) ? tip : undefined;
  };
  const styles = compact ? COMPACT : COMFORTABLE;
  const labelled = useLabelled();
  // Showing or hiding the rare rows slides the rows below and fades them in or out.
  // Another position's moves are another list, so leaving one with its rare rows shown
  // swaps the rows at once instead of fading them, while rows reordered in one position
  // (a deeper search re-ranking Stockfish's) still glide.
  const list = (
    <MotionList key={position} layoutDependency={rareShown}>
      {rows.map((candidate, index) => (
        <MotionView key={candidate.move.uci} id={candidate.move.uci}>
          <Row
            candidate={candidate}
            main={candidate === main}
            topEngine={candidate === engineBest}
            added={stepRows.includes(candidate)}
            verdict={verdicts?.get(candidate.move.uci)}
            opportunity={opportunities?.has(candidate.move.uci) ?? false}
            step={steps?.get(candidate.move.uci)}
            pointed={candidate.move.uci === pointed}
            loading={candidate.move.uci === loadingMove}
            played={candidate.move.uci === played}
            mark={marks.get(candidate.move.uci)}
            // Every row keeps room for a mark once one has one, so their shares line up.
            markSlot={shownMarks.size > 0}
            leadsTo={compact && !leadsAlways ? undefined : leadsTo(candidate)}
            styles={styles}
            evaluation={verdicts && evaluation(candidate)}
            share={rowShares[index].share}
            // Every row keeps room for a share once one has one, so the columns line up.
            shareSlot={firstShare >= 0}
            shareTip={rowTip(index)}
            playable={playable}
            onPlay={onPlay}
            onPoint={onPoint}
            onTabOut={!rare.length && index === rows.length - 1 ? onTabOut : undefined}
          />
        </MotionView>
      ))}
      {rare.length ? (
        <MotionView id={RARE_TOGGLE}>
          <RareToggle
            styles={styles}
            count={rare.length}
            shown={rareShown}
            onToggle={() => onShowRare(!rareShown)}
            onTabOut={onTabOut}
          />
        </MotionView>
      ) : null}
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
        <MarkLegend marks={shownMarks} />
      </View>
      <Surface elevation="sunken" border="subtle" radius="md" style={styles.list}>
        {list}
      </Surface>
    </Stack>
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
  readonly onTabOut: () => void;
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

interface RowProps {
  readonly candidate: Candidate;
  readonly main: boolean;
  /** One of Stockfish's moves listed after the guide's: marked as its top move. */
  readonly topEngine: boolean;
  /** A move only an opportunity lists (`stepRows`). */
  readonly added: boolean;
  /** Stockfish's verdict on a guide's move. */
  readonly verdict?: EngineVerdict;
  /** The row is an opportunity (the list's `opportunities`). */
  readonly opportunity: boolean;
  /** What its move does in an opened guide's trap. */
  readonly step?: TrapStep;
  /** The move a reviewed game played here. */
  readonly played: boolean;
  readonly pointed: boolean;
  /** Its move picked the lesson loading: a sweep along its foot shows the wait. */
  readonly loading: boolean;
  readonly mark?: Mark;
  /** Some row of the list has a mark, so this one keeps room for one. */
  readonly markSlot: boolean;
  readonly leadsTo?: string;
  /** The list's density's styles. */
  readonly styles: Styles;
  /**
   * How the move changes the position for the learner, in pawns ("+2.9"),
   * when the list shows it: empty while Stockfish judges the move.
   */
  readonly evaluation?: string;
  /** The move's share of the games, when worth showing. */
  readonly share?: number;
  /** Some row of the list shows a share, so this one keeps room for one. */
  readonly shareSlot: boolean;
  /** Whose games the share counts, in a tooltip on it. */
  readonly shareTip?: string;
  readonly playable: boolean;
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
  verdict,
  opportunity: listed,
  step,
  pointed,
  loading,
  played,
  mark,
  markSlot,
  leadsTo,
  styles,
  evaluation,
  share,
  shareSlot,
  shareTip,
  playable,
  onPlay,
  onPoint,
  onTabOut,
}: RowProps) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const { move, san, engine } = candidate;
  const reply = step?.kind === 'reply' ? step : undefined;
  // A mistake the opened guide's trap counts is one too.
  const opportunity = listed || reply?.cost !== undefined;
  const tone = toneColors[candidateTone(candidate, main, opportunity)];
  const mates = (step?.kind === 'reply' || step?.kind === 'answer') && step.mates;
  // The row's # says more than any cost.
  const cost = opportunity && !mates ? mistakeCost(reply, verdict) : undefined;
  // Said in the badge's tooltip, not on the row, whose numbers are pawns and shares.
  const costWords = cost === undefined ? undefined : costTip(cost);
  const stepped = step && stepCaption(step);
  // Once the move is played, the chance of getting to a trap; 'done' where the
  // learner's next move sets one, which shows a check instead.
  const afterMove = step?.kind === 'leads' ? (step.next ? 'done' : step.chance) : undefined;
  const namesTip = step && trapsTip(step);
  // The board marks Stockfish's best, the top move listed beside the guide's.
  const hollow = candidate.rare || added || (engine && !main && !topEngine);
  const point = () => onPoint(move.uci);
  // Whether it has a share cell: its share, or the room for one where another row has one.
  const hasShareCell = share !== undefined || shareSlot;
  // The guide's book move, or one an opportunity's line adds.
  const book = bookLabel(move);
  // Stockfish's verdict on the move, with any cost, said in its badge's tooltip;
  // on its top move beside the guide's (always its best), why that is listed.
  const verdictTip = verdict && (topEngine ? TOP_ENGINE.tip : verdictText(verdict));
  const judgement = verdictTip && {
    quality: verdict.quality,
    tip: costWords ? `${verdictTip}. ${costWords}.` : verdictTip,
  };
  const setUpTip = afterMove === 'done' ? SET_UP.next : SET_UP.afterMove;
  const mateMark = (
    <Text role="caption" tone="danger" style={styles.mate}>
      {MATE_MARK}
    </Text>
  );
  const defenceMark = <Icon name={BEST_DEFENCE.icon} size={14} color={color.tones.accent.text} />;
  // Muted, not a check: the move played may be any move, the guide's or not.
  const playedMark = <InfoMark name="location-outline" size={14} />;
  // What the row's tooltips explain, in the row's order, each with what it explains.
  const explanations: Explanation[] = [
    book && {
      about: <QualityBadge quality={book} size={styles.badgeSize} />,
      says: qualityTip(book),
    },
    judgement && {
      about: <QualityBadge quality={judgement.quality} size={styles.badgeSize} />,
      says: judgement.tip,
      named: true,
    },
    played && { about: playedMark, says: PLAYED, named: true },
    mates && { about: mateMark, says: MATES, named: true },
    reply?.best && { about: defenceMark, says: BEST_DEFENCE.tip, named: true },
    namesTip && stepped && { about: stepped, says: namesTip },
    afterMove !== undefined && {
      about: <SetUpMark afterMove={afterMove} size={styles.badgeSize - 2} />,
      says: setUpTip,
    },
    shareTip && share !== undefined && { about: shareText(share), says: shareTip },
  ].filter((part) => !!part);
  // Read after the label, with what a press does first.
  const [hinted, hintText] = useSpokenHint(
    sentences([
      playable ? 'Plays this move' : 'Shows this move on the board',
      ...explanations.filter(({ named }) => !named).map(({ says }) => says),
    ]),
  );
  // Keyboard focus shows the same explanations beside the row, as its
  // tooltips only open on a pointer (they take no focus inside the row's button).
  const row = useRef<ComponentRef<typeof View>>(null);
  const [explaining, setExplaining] = useState(false);

  // Where the move leads, or the trap's step, under it; a compact row's runs under its numbers too.
  const caption = stepped ? (
    // The trap's step says more than where the move leads, at either density;
    // its chance goes under it where the line has no room for both.
    <View style={[styles.title, STATIC.wraps]}>
      <MaybeTip tip={namesTip}>
        <Text
          role="caption"
          numberOfLines={1}
          style={[styles.step, { color: color.tones.success.text }, namesTip && TIPPED_TEXT]}
        >
          <Span>
            <Notation>{stepped}</Notation>
          </Span>
        </Text>
      </MaybeTip>
      {afterMove === undefined ? null : (
        // Once this move is played, how often games go on to any trap (`withChances`),
        // rounded as the row's share is; a check where the set-up is done.
        <Tip tip={setUpTip} style={STATIC.tipped}>
          <SetUpMark afterMove={afterMove} size={styles.badgeSize - 2} tipped />
        </Tip>
      )}
    </View>
  ) : leadsTo ? (
    <Text role="caption" tone="secondary" numberOfLines={1}>
      {leadsTo}
    </Text>
  ) : null;

  return (
    <>
      <Pressable
        ref={row}
        accessibilityRole="button"
        accessibilityLabel={[
          san,
          played && PLAYED,
          book && qualityLooks[book].name,
          share !== undefined && `${shareText(share)} of games`,
          topEngine ? TOP_ENGINE.label : verdict && verdictText(verdict),
          costWords,
          reply?.best && BEST_DEFENCE.tip,
          mates && MATES,
          stepped,
          typeof afterMove === 'number' && spokenSetUpAfter(chanceText(afterMove)),
          mark && SPOKEN_MARKS[mark],
        ]
          .filter(Boolean)
          .join(', ')}
        // Never disabled: a row that doesn't play still previews its move.
        {...hinted}
        onPress={playable ? () => onPlay(candidate) : point}
        onLongPress={point}
        // On the first move, replacing the preview before mid-slide. A move, not
        // an enter: a list that changes under a still mouse previews nothing
        // until the mouse moves. Leaving keeps the preview (the screen ends it),
        // so the learner can go on to its notes; a row crossed on the way there,
        // for less than `HOLD_MS`, gives the card back to the row held before.
        onPointerMove={({ nativeEvent, timeStamp }) => {
          if (!pointed && hovers(nativeEvent.pointerType)) onPoint(move.uci, timeStamp);
        }}
        onKeyDown={tabOut(onTabOut)}
        onFocus={(event) => {
          point();
          if (keyboardFocused(event)) setExplaining(true);
        }}
        onBlur={() => setExplaining(false)}
        style={({ pressed }) => [
          styles.row,
          (pointed || (pressed && playable)) && {
            backgroundColor: color.tones.neutral.subtle,
          },
        ]}
      >
        <View style={styles.line}>
          <View
            style={[
              styles.dot,
              hollow ? { borderWidth: 2, borderColor: tone } : { backgroundColor: tone },
            ]}
          />
          <View style={styles.move}>
            <View style={styles.title}>
              <Text role="body" style={styles.san} {...SHRINK_TO_LINE}>
                <Notation>{san}</Notation>
              </Text>
              {book ? (
                <TippedBadge quality={book} size={styles.badgeSize} tip={qualityTip(book)} />
              ) : null}
              {/* Each badge says what it means on a resting mouse or a tap; the row's label says it aloud. */}
              {judgement ? (
                <TippedBadge
                  quality={judgement.quality}
                  size={styles.badgeSize}
                  tip={judgement.tip}
                />
              ) : evaluation === '' ? (
                // Its room while Stockfish judges the move, so the badge landing moves nothing.
                <View style={styles.badgeRoom} />
              ) : null}
              {played ? <Tip tip={PLAYED}>{playedMark}</Tip> : null}
              {mates ? <Tip tip={MATES}>{mateMark}</Tip> : null}
              {reply?.best ? <Tip tip={BEST_DEFENCE.tip}>{defenceMark}</Tip> : null}
              {move.risk ? (
                <Text role="caption" tone="secondary" style={styles.risk}>
                  {move.risk}
                </Text>
              ) : null}
            </View>
            {styles.compact ? null : caption}
          </View>
          {evaluation === undefined && !hasShareCell ? null : (
            <View style={styles.numbers}>
              {evaluation === undefined ? null : (
                <Text role="caption" tone="secondary" style={styles.evaluation}>
                  {evaluation}
                </Text>
              )}
              {hasShareCell ? (
                <ShareCell share={share} tip={shareTip} tone={tone} styles={styles} />
              ) : null}
            </View>
          )}
          {markSlot ? <MarkSlot mark={mark} /> : null}
        </View>
        {styles.compact && caption ? <View style={styles.under}>{caption}</View> : null}
        {loading ? (
          // Silk's track is full width, so the insets go on a view around it.
          <View style={styles.sweep}>
            <Progress size="sm" tone="accent" label={LOADING.detail} />
          </View>
        ) : null}
        {hintText}
      </Pressable>
      {explanations.length ? (
        <Tooltip.Root open={explaining} onOpenChange={setExplaining} anchor={row}>
          <Tooltip.Content side="bottom">
            <Explanations parts={explanations} />
          </Tooltip.Content>
        </Tooltip.Root>
      ) : null}
    </>
  );
}

/** One of a row's explanations: the part of the row it explains, and what it says. */
interface Explanation {
  /** The mark, as the row shows it: a badge or icon, or its words as a string. */
  readonly about: ReactNode;
  readonly says: string;
  /** The row's label already says it, so its spoken hint leaves it out. */
  readonly named?: boolean;
}

/**
 * Where a move's set-up stands once it is played: how often games go on to a
 * trap, or a check where the learner's next move sets one. `tipped` marks
 * the chance as words that open a tip, as it is in the row.
 */
function SetUpMark({
  afterMove,
  size,
  tipped = false,
}: {
  readonly afterMove: number | 'done';
  readonly size: number;
  readonly tipped?: boolean;
}) {
  return (
    <>
      <InfoMark name={SET_UP.icon} size={size} />
      {afterMove === 'done' ? (
        <InfoMark name={SET_UP.doneIcon} size={size} style={STATIC.gap} />
      ) : (
        <Text role="caption" tone="secondary" style={[STATIC.chance, tipped && TIPPED_TEXT]}>
          <Span>{chanceText(afterMove)}</Span>
        </Text>
      )}
    </>
  );
}

/**
 * A row's explanations in one tooltip, for keyboard focus: each under the
 * part of the row it explains, set apart by a rule.
 */
function Explanations({ parts }: { readonly parts: readonly Explanation[] }) {
  const { theme } = useTheme();
  return (
    <View style={STATIC.explanations}>
      {parts.map(({ about, says }, index) => (
        <View
          key={index}
          style={[
            STATIC.explanation,
            index > 0 && [STATIC.ruled, { borderTopColor: theme.semantic.color.borderSubtle }],
          ]}
        >
          {/* A badge or icon is a view, laid out in a row; only words go in a line of text. */}
          <View style={STATIC.about}>
            {typeof about === 'string' ? (
              <Text role="label">
                <Notation>{about}</Notation>
              </Text>
            ) : (
              about
            )}
          </View>
          <Text role="caption">
            <Notation>{says}</Notation>
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * A row's share of the games: a bar, unless the row is compact, and the
 * share in words, with `tip` saying whose games it counts. Without `share`
 * it is empty, keeping the room a share takes so the list's columns line up.
 */
function ShareCell({
  share,
  tip,
  tone,
  styles,
}: {
  readonly share?: number;
  readonly tip?: string;
  /** The bar's color, the row's dot's. */
  readonly tone: string;
  readonly styles: Styles;
}) {
  const { theme } = useTheme();
  return (
    <View style={styles.share}>
      {/* A compact row has no room for the bar. */}
      {styles.compact ? null : (
        <View
          style={[
            styles.track,
            share !== undefined && { backgroundColor: theme.semantic.color.tones.neutral.subtle },
          ]}
        >
          {share === undefined ? null : (
            <View style={[styles.fillBar, { width: `${share * 100}%`, backgroundColor: tone }]} />
          )}
        </View>
      )}
      <MaybeTip tip={tip}>
        {/* Marked where a tap explains it; in a span, as TIPPED_TEXT asks. */}
        <Text role="caption" tone="secondary" style={[styles.percent, tip && TIPPED_TEXT]}>
          <Span>{share === undefined ? '' : shareText(share)}</Span>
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
 * What a move does for an opportunity, under its row: "leads to" its trap
 * (by its set-up's name, where it has one) on the way there, or "You set X
 * next" where the learner's next move sets it; "sets the
 * trap"; after a reply, the learner's answer ("Then Nxe4!" after a mistake);
 * the answer "punishes Bg5", or "keeps the trap" after a move that wasn't one.
 */
function stepCaption(step: TrapStep): string | undefined {
  switch (step.kind) {
    case 'leads': {
      if (step.next) return `You set ${step.name ?? 'a trap'} next`;
      const traps = captionTraps(step);
      return traps.length > 1
        ? `Leads to ${traps.length} traps`
        : `Leads to ${traps[0] ?? 'a trap'}`;
    }
    case 'enters':
      return 'Sets the trap';
    case 'reply':
      return step.answer && `Then ${step.answer.san}${step.cost === undefined ? '' : '!'}`;
    case 'answer':
      return step.punishes ? `Punishes ${step.punishes.san}` : 'Keeps the trap';
  }
}

/**
 * The traps a "leads" step's caption counts, by name: those its games get to
 * where the band counts them, else the route's nearest.
 */
function captionTraps(step: Extract<TrapStep, { kind: 'leads' }>) {
  return step.traps ?? [step.name];
}

/** The most traps a caption's tooltip names; the rest it counts. */
const NAMED_TRAPS = 5;

/**
 * The traps a step's caption counts, by name, nearest first: "Leads to Pin
 * that backfires, Bishop check on f2 and Knight and queen raid", the unnamed
 * and those past `NAMED_TRAPS` counted ("and 3 more"). None where the caption
 * names its one trap (as "You set X next" does), or none of them has a name.
 */
export function trapsTip(step: TrapStep): string | undefined {
  if (step.kind !== 'leads') return undefined;
  if (step.next) return undefined;
  const traps = captionTraps(step);
  const named = traps.filter((name) => name !== undefined).slice(0, NAMED_TRAPS);
  if (traps.length < 2 || !named.length) return undefined;
  const more = traps.length - named.length;
  return `Leads to ${listed(more ? [...named, `${more} more`] : named)}`;
}

const MATES = 'Your answer mates';
/** A reviewed game's move, among the guide's. */
const PLAYED = 'Played in the game';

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

/**
 * `children` with `tip` in a tooltip where there is one, as wide as they
 * need: whose games a share counts, or the traps a caption counts. The words
 * stay out of the panel until asked for; screen readers hear them in the row's hint.
 */
function MaybeTip({ tip, children }: { readonly tip?: string; readonly children: ReactNode }) {
  return tip ? (
    <Tip tip={tip} style={STATIC.tipped}>
      {children}
    </Tip>
  ) : (
    children
  );
}

const STATIC = StyleSheet.create({
  // Around a share's or a chance's number, or a caption, as wide as it needs.
  tipped: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  chance: { fontFamily: fonts.mono, marginLeft: 2 },
  gap: { marginLeft: 2 },
  wraps: { flexWrap: 'wrap', rowGap: 0 },
  explanations: { gap: 6 },
  explanation: { gap: 2 },
  ruled: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  // What a part explains, as the row shows it: an icon beside its number.
  about: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});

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
 * A move on one line, whose text shrinks when its row has too little room
 * for it, rather than push its badge over the share. Off the web only: the
 * web's text doesn't scale with the system's, so its rows have room.
 */
const SHRINK_TO_LINE = NARROW_CSS_LOADS
  ? {}
  : ({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.55 } as const);

/** Space between a row's move and its badge. */
const TITLE_GAP = 8;
/** Space between a compact row's score and share: a right-aligned number rarely fills its width. */
const COMPACT_NUMBERS_GAP = 4;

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
    // A row's line: its dot, move and numbers, over a compact row's caption (`under`).
    row: { justifyContent: 'center', gap: 1, paddingHorizontal: inset, outlineOffset: -2, ...row },
    line: { flexDirection: 'row', alignItems: 'center', gap },
    dot: { width: dot, height: dot, borderRadius: dot / 2 },
    badgeRoom: { width: badge, height: badge },
    // Along the row's foot, over its padding, so the rows keep their places.
    sweep: { position: 'absolute', left: inset, right: inset, bottom: 0 },
    // Text lines up with the rows' moves, past the dot and its gap.
    toggle: { paddingLeft: inset + dot + gap },
    // Off the web, too long a move shrinks to its line (`SHRINK_TO_LINE`) rather than push its badge over the share.
    san: { fontFamily: fonts.mono, fontSize: san, flexShrink: 1 },
    // A compact row's caption runs under its numbers as well as its move.
    under: { paddingLeft: dot + gap },
    // With the caption under them, a compact row's numbers sit side by side as
    // columns; where the move needs their room, they give it first (`flexShrink`),
    // the share going over the score (`wrap-reverse`), but never narrower than
    // the wider of them, a score.
    numbers: compact
      ? {
          flexDirection: 'row',
          flexWrap: 'wrap-reverse',
          justifyContent: 'flex-end',
          columnGap: COMPACT_NUMBERS_GAP,
          flexShrink: 100,
          minWidth: COMPACT_SCORE,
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
  move: { flexGrow: 1, flexShrink: 1, gap: 1 },
  title: { flexDirection: 'row', alignItems: 'center', gap: TITLE_GAP },
  risk: { textTransform: 'capitalize' },
  mate: { fontFamily: fonts.mono, fontWeight: '600' },
  // A step's caption shrinks only when it alone overflows its line:
  // its chance wraps under it first.
  step: { flexShrink: 1 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { width: 52, height: 4, borderRadius: 2, overflow: 'hidden' },
  fillBar: { height: '100%', borderRadius: 2 },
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
 * web, over the fade at a scroll's foot.
 */
export const comfortableFloor = (list: Omit<Props, 'density'>, rows: number) =>
  36 + Math.min(rows, shownRows(list).length) * 59 + NARROW_PX.fade;

/** A phone's rows: a short line each, as tall as a thumb can still pick out. */
const COMPACT_ROW = {
  inset: COMPACT_INSET,
  gap: 8,
  dot: 8,
  san: 16,
  badge: 14,
  row: { minHeight: 32, paddingVertical: 2, borderRadius: 10 },
} as const satisfies Metrics;
const COMPACT = rowStyles(COMPACT_ROW, true);

/**
 * A compact list's width beside another pane: a row with a piece's
 * capture (Nxe4), both its badges, its score, its share and its progress mark.
 * It is the same for every list, so nothing that lands late (a row, a score,
 * a caption, a mark) moves the pane beside it.
 */
export function useCompactListWidth() {
  const fontScale = useFontScale();
  const { inset, gap, dot, san, badge } = COMPACT_ROW;
  const words = san * (FIGURINE_ADVANCE + 3 * MONO_ADVANCE) + COMPACT_SCORE + COMPACT_SHARE;
  const title = dot + gap + 2 * (TITLE_GAP + badge);
  const rest = 2 * inset + title + gap + COMPACT_NUMBERS_GAP + gap + MARK_SIZE;
  return Math.ceil(rest + words * fontScale);
}
