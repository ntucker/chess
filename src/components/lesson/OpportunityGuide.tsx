import { Badge, Pressable, Spinner, Surface, Text, useTheme } from '@reactive/silk-native';
import { Fragment, type ReactNode, useDeferredValue, useEffect, useEffectEvent } from 'react';
import { Text as RNText, StyleSheet, View } from 'react-native';

import { percent } from '@/analysis/quality';
import { ButtonWithControls } from '@/components/ButtonWithControls';
import { Eyebrow } from '@/components/Eyebrow';
import { FOLD_TOGGLE, FoldBranch, type Folding } from '@/components/FoldTree';
import { type IconAction, IconActions } from '@/components/IconActions';
import { Notation } from '@/components/Notation';
import { useSpokenHint } from '@/components/SpokenHint';
import { HeadingTip, Tip } from '@/components/Tip';
import { useCloseKeys } from '@/components/useCloseKeys';
import { type Color, colorName, shownMove } from '@/game/replay';
import type { Doubt } from '@/lesson/doubt';
import type { Branch } from '@/lesson/guideWalk';
import { creditedWriter, type Note, type Uci } from '@/lesson/lesson';
import type { MeterValues } from '@/lesson/opportunities';
import {
  type GuideMove,
  type GuideOutline,
  type GuidePlace,
  type GuideReply,
  guideName,
  type OpportunityGuide as Guide,
  guideRowPreview,
  guideRows,
} from '@/lesson/opportunityGuide';
import type { RouteWord } from '@/lesson/opportunityList';
import { sameOpportunity } from '@/lesson/peek';
import type { Walked } from '@/lesson/routeWalk';
import { type CountedShare, playedOnce } from '@/lesson/share';
import { mistakeTip } from '@/lesson/trapMarks';
import type { GuideRowPreview } from '@/lesson/view';
import { nextBoard, type RowFamily, trapChipName } from '@/opportunity/families';
import type { SetupMeasureRun } from '@/opportunity/useFinder';
import { estimateSource, type ReplySource } from '@/opportunity/walk';
import { gameNoun, type NamedPerson } from '@/profile/person';
import type { Mark } from '@/progress/progress';
import { type Density, FadingScroll, useKeepInView } from '@/theme/Narrow';
import { fonts, lineHeightOf } from '@/theme/theme';

import { MODEL_MARK_WIDTH, ModelMark } from './IdeaCard';
import { BEST_DEFENCE, MATE_MARK, Meters, spokenMeters } from './OpportunityMeters';
import { DOUBT_TIPS, DoubtMark, OnceMark, playedText, spokenPlayed } from './PlayedCount';
import { PointingArea } from './PointingArea';
import { MarkSlot, SPOKEN_MARKS } from './ProgressMark';
import { usePreviewPress } from './usePreviewPress';
import { Icon, type IconName } from '@/components/Icon';

/** What an opened guide shows whatever the mode: its entering move, its measure and what its buttons do. */
interface Frame {
  readonly guide: Pick<Guide, 'key' | 'entering'>;
  /** Closes the guide: back to the game, and the page it was opened from, as left. */
  readonly onBack: () => void;
  /** Saves the opportunity, or forgets it once saved; none for a lesson's own the learner hasn't saved. */
  readonly bookmark?: IconAction;
  /** Its measure on this device, while it runs or once it stopped short; none once its lines are whole. */
  readonly measure?: Pick<SetupMeasureRun, 'running' | 'retry'>;
  /** The person whose replies it lists, where they have games; none where it was measured against players at a level. */
  readonly person?: NamedPerson;
  /** Where a saved or found one's shares come from; none for a lesson's own, whose counts they are. */
  readonly source?: ReplySource;
}

/** The whole guide, in Explore. */
interface Whole {
  readonly shown: 'all';
  readonly guide: Guide;
  /** Each row's progress mark, by its id (`guideMarks`); a row with none is absent. */
  readonly marks: ReadonlyMap<string, Mark>;
  /** The opportunity's meters, as its row in the list reads them. */
  readonly meters: MeterValues;
  /** What those rest on, where it is a single game of the person's. */
  readonly doubt?: Doubt;
  /** Where the board is in it (`guidePlace`): the rows being played are marked, those it played through open. */
  readonly place: GuidePlace;
  /**
   * A row's trap family (`rowFamily`), asked as the row shows: a mistake row's
   * chip steps the board through the family's boards. A row with none has no chip.
   */
  readonly familyOf: (reply: GuideReply) => RowFamily | undefined;
  /** The learner picks a row: the game goes to that branch, `path` the moves from the set-up. */
  readonly onJump: (path: readonly Uci[]) => void;
  /** The guide row the board previews, if any. */
  readonly previewed?: GuideRowPreview;
  /** The learner hovers, holds or focuses a row: the board previews its last moves. */
  readonly onPreview: (row: GuideRowPreview) => void;
  /**
   * The mouse or focus leaves the tree (`PointingArea`), or the finger
   * holding a row lifts: the preview ends. Moving between rows keeps one up.
   */
  readonly onPreviewEnd: () => void;
}

/**
 * The replies alone, in Practice, which tests the trap: the tree, the
 * learner's answers and the guide's name, meters and idea, which give it
 * away, wait for Explore, and the rows neither jump nor preview.
 */
interface Branches {
  readonly shown: 'branches';
  /** The replies a run passes, with their marks (`countedBranches`). */
  readonly replies: readonly Branch[];
  /** Whether a closer look found no trap here, which gives no answer away. */
  readonly noTrap: boolean;
}

/** The opportunity the address opened, as its guide: all of it, or in Practice its replies (`opportunitiesShown`). */
export type OpenedOpportunity = Frame & (Whole | Branches);

type Props = OpenedOpportunity & {
  /** The opponent's color, whose replies the guide lists. */
  readonly opponent: Color;
  readonly density: Density;
};

/**
 * An opened opportunity, in the list's place (docs/plans/opportunity-guide.md):
 * a back button, its name (else the entering move) and meters, its idea in
 * one sentence where the importer wrote one, then its tree (`GuideTree`). In
 * Practice, its entering move and the replies a run passes (`PracticeReplies`).
 * A set-up measured on the device fills in as Stockfish searches, a spinner
 * beside its meters meanwhile, or a retry where an answer failed. Where that
 * found no trap, a line above the replies says so.
 */
export function OpportunityGuide(props: Props) {
  const { guide, onBack, bookmark, measure, density } = props;
  // Escape, and Android's Back, close it as they would a dialog.
  useCloseKeys(onBack);
  const { name, namedBy, idea, meters, doubt } =
    props.shown === 'all' ? { ...props.guide, meters: props.meters, doubt: props.doubt } : {};
  return (
    <View style={[styles.guide, density === 'comfortable' && styles.fill]}>
      <View style={styles.head}>
        <IconActions actions={[{ icon: 'arrow-back', tip: 'Close the guide', onPress: onBack }]} />
        <GuideTitle
          guide={{ name, entering: guide.entering }}
          spoken={meters && [...spokenMeters(meters), ...(doubt ? [DOUBT_TIPS[doubt]] : [])]}
          marks={[
            ...(doubt ? [<DoubtMark key="doubt" tip={DOUBT_TIPS[doubt]} />] : []),
            ...(namedBy ? [<ModelMark key="name" writer={namedBy} what="name" />] : []),
          ]}
        />
        {meters ? <Meters {...meters} meter={styles.meter} /> : null}
        {measure?.running ? (
          <Tip tip={MEASURING_TIP}>
            <Spinner size="sm" tone="accent" label="Searching its lines" />
          </Tip>
        ) : null}
        <IconActions
          actions={[
            ...(measure?.retry && !measure.running
              ? [{ icon: 'refresh', tip: RETRY_TIP, onPress: measure.retry } as const]
              : []),
            ...(bookmark ? [bookmark] : []),
          ]}
        />
      </View>
      {idea ? <SetupIdea note={idea} withName={!!name && !namedBy} /> : null}
      {props.shown === 'all' ? <GuideTree {...props} /> : <PracticeReplies {...props} />}
    </View>
  );
}

/** The rows' card: scrolling in a wide panel, where it takes the height it is given, as the list does; a phone's page scrolls it. */
function RowsCard({
  density,
  children,
}: {
  readonly density: Density;
  readonly children: ReactNode;
}) {
  const wide = density === 'comfortable';
  return (
    <Surface
      elevation="sunken"
      border="subtle"
      radius="md"
      style={[styles.card, wide && styles.fill]}
    >
      {wide ? <FadingScroll style={styles.fill}>{children}</FadingScroll> : children}
    </Surface>
  );
}

/** Heads the opponent's replies, saying so where the set-up traps none of them. */
function RepliesHead({
  opponent,
  person,
  source,
  noTrap,
}: Pick<Props, 'opponent' | 'person' | 'source'> & { readonly noTrap: boolean }) {
  // A lesson counts its players; the finder asks Maia wherever the person's games run out.
  const others = source
    ? `Maia ${estimateSource(source).rating}'s guess`
    : "of other players' games, or Maia's guess where few of those get here";
  return (
    <>
      <Section
        label={`${person?.name ?? colorName(opponent)}'s replies`}
        tip={
          person &&
          `A count like 8/9 is of ${person.name}'s own ${gameNoun(person)}s. Where ${person.name} has none, a percentage is ${others}.`
        }
      />
      {noTrap ? (
        <Text role="bodySm" tone="secondary" style={styles.noTrap}>
          No trap found on a closer look.
        </Text>
      ) : null}
    </>
  );
}

/** The opponent's `replies` a Practice run passes, each with its mark. */
function PracticeReplies({
  replies,
  noTrap,
  opponent,
  person,
  source,
  density,
}: Pick<Branches, 'replies' | 'noTrap'> &
  Pick<Props, 'opponent' | 'person' | 'source' | 'density'>) {
  const markSlot = replies.some(({ mark }) => mark);
  return (
    <RowsCard density={density}>
      <RepliesHead opponent={opponent} person={person} source={source} noTrap={noTrap} />
      {replies.map((reply) => (
        <BranchRow key={reply.id} reply={reply} markSlot={markSlot} />
      ))}
    </RowsCard>
  );
}

/**
 * The guide's tree: "Get there", the route to the set-up, then each of the
 * opponent's replies walked to its end, every opponent move with its share in
 * the band and none of the learner's. A mistake is red with a "?", its cost
 * beside it (or # where it is mated), the learner's answer green; a shield
 * marks the best defence. Each branch folds (›), and opens as the board plays
 * through it, as the book's lines do, so playing move by move reveals it a
 * step at a time. Pressing a row takes the game to it, as the scoresheet
 * does; the row being played keeps in view. Hovering, holding or focusing one
 * previews its last three moves on the board (`guideRowPreview`).
 */
function GuideTree({
  guide,
  opponent,
  person,
  source,
  place,
  marks,
  familyOf,
  onJump,
  previewed,
  onPreview,
  onPreviewEnd,
  density,
}: Whole & Pick<Props, 'opponent' | 'person' | 'source' | 'density'>) {
  // Whether the rows show their family chips: a render after the tree mounts, so it draws before
  // its families are worked out, which takes a big lesson a moment (`rowFamily`).
  // This hook stays above the values the rows are made of: the React Compiler can't keep a value
  // made before a hook and used after it.
  const chipped = useDeferredValue(true, false);
  const row = (reply?: GuideReply) => guideRowPreview(guide, reply);
  // The board of `reply`'s trap family the board shows, by its index, if it shows one.
  const shownStep = (reply?: GuideReply) =>
    reply && previewed?.step?.row === reply.id ? previewed.step.index : undefined;
  const previewing: Previewing = {
    row,
    // Pointing at a row whose chip steps the board keeps its step.
    onPreview: (reply) => {
      if (shownStep(reply) === undefined) onPreview(row(reply));
    },
    onPreviewEnd,
    previews: (reply) =>
      previewed !== undefined &&
      (shownStep(reply) !== undefined || sameOpportunity(previewed, row(reply))),
  };
  const stepping = (reply: GuideReply): Stepping | undefined => {
    const family = chipped ? familyOf(reply) : undefined;
    if (!family) return undefined;
    const shown = shownStep(reply);
    return { family, shown, onStep: () => onPreview(nextBoard(family, shown)) };
  };
  const folding = guideFolding(place, marks, onJump, previewing, stepping, density);
  // Its preview goes with it. Each row ends its own; a measure filling in can change a pointed
  // row's preview, which no row then claims, or Back would leave the board showing it.
  const endUnclaimedPreview = useEffectEvent(() => {
    if (previewed?.kind === 'guideRow' && !guideRows(guide).some(previewing.previews))
      onPreviewEnd();
  });
  useEffect(() => () => endUnclaimedPreview(), []);
  return (
    <PointingArea onLeave={onPreviewEnd} style={density === 'comfortable' && styles.fill}>
      <RowsCard density={density}>
        <Section label="Get there" />
        <RouteRow guide={guide} here={place.route} onJump={onJump} previewing={previewing} />
        <RepliesHead opponent={opponent} person={person} source={source} noTrap={!guide.cause} />
        {/* Under the section's heading, as the opening list's variations are under its
        opening: depth 1, so the lines under each reply hang from its chevron. */}
        {guide.replies.map((reply) => (
          <FoldBranch key={reply.id} node={reply} depth={1} gutter folding={folding} />
        ))}
      </RowsCard>
    </PointingArea>
  );
}

/** The set-up's idea: its sentence, and the mark crediting the model that wrote it, and the name too (`withName`). */
function SetupIdea({ note, withName }: { readonly note: Note; readonly withName: boolean }) {
  const writer = creditedWriter(note);
  return (
    <View style={styles.idea}>
      <Text role="bodySm" tone="secondary" style={styles.ideaText}>
        {note.text}
      </Text>
      {writer ? <ModelMark writer={writer} what={withName ? 'name and idea' : 'idea'} /> : null}
    </View>
  );
}

const MEASURING_TIP =
  "Searching on this device: the first replies show within seconds, or once a player's games are loaded, and deeper lines fill in as Stockfish looks at them.";

/** A walk that stopped short: some answer failed, which a retry asks again. */
export const STOPPED_SHORT = 'The search stopped short: an engine, lichess or chess.com failed.';

const RETRY_TIP = `${STOPPED_SHORT} Try again`;

/** A mistake row's trap family, the board of it shown, if one, and showing the next. */
interface Stepping {
  readonly family: RowFamily;
  /** The board of `family` the board shows, by its index; none while it shows none of them. */
  readonly shown?: number;
  readonly onStep: () => void;
}

/** What previewing a row does: the board shows `reply`'s row, or "Get there"'s without one. */
interface Previewing {
  /** What `reply`'s row previews, or "Get there"'s without one. */
  readonly row: (reply?: GuideReply) => GuideRowPreview;
  readonly onPreview: (reply?: GuideReply) => void;
  readonly onPreviewEnd: () => void;
  /** Whether the board previews `reply`'s row already, or "Get there"'s without one. */
  readonly previews: (reply?: GuideReply) => boolean;
}

/**
 * An opportunity's title, as one header: "Opportunity" over its name (its
 * set-up's name in words, else its entering move in notation). It
 * takes the room its row leaves; `spoken` follows the name for a screen
 * reader, and `marks` end its first line, so the name keeps the whole width.
 */
export function GuideTitle({
  guide,
  spoken = [],
  marks = [],
}: {
  readonly guide: Pick<Guide, 'name' | 'entering'>;
  readonly spoken?: readonly string[];
  /** Each no wider than a `ModelMark`. */
  readonly marks?: readonly ReactNode[];
}) {
  const name = guideName(guide);
  return (
    <View style={styles.title}>
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={['Opportunity', name, ...spoken].join(', ')}
      >
        <Eyebrow numberOfLines={1} style={{ paddingRight: marks.length * MODEL_MARK_WIDTH }}>
          Opportunity
        </Eyebrow>
        {/* A name of a few words wraps rather than cut off beside the meters. */}
        <Text role="headingSm" numberOfLines={2}>
          {guide.name ?? <Notation>{name}</Notation>}
        </Text>
      </View>
      {/* Beside the header, not in it, which screen readers take as one. */}
      {marks.length > 0 ? <View style={styles.titleMarks}>{marks}</View> : null}
    </View>
  );
}

/** How the guide's tree folds (`FoldBranch`): each branch the board has played through open. */
function guideFolding(
  place: GuidePlace,
  marks: ReadonlyMap<string, Mark>,
  onJump: (path: readonly Uci[]) => void,
  previewing: Previewing,
  stepping: (reply: GuideReply) => Stepping | undefined,
  density: Density,
): Folding<GuideReply> {
  return {
    children: (reply) => reply.replies,
    key: (reply) => reply.id,
    startsOpen: (reply) => place.reached.has(reply.id),
    toggleLabel: (reply) => `Lines after ${reply.move.san}`,
    lineHeight: () => 2 * ROW_PAD + lineHeightOf('bodySm'),
    row: (reply) => (
      <ReplyRow
        reply={reply}
        progress={marks.get(reply.id)}
        markSlot={marks.size > 0}
        here={place.playing.has(reply.id)}
        onJump={onJump}
        previewing={previewing}
        stepping={stepping(reply)}
        compact={density === 'compact'}
      />
    ),
  };
}

/** A small heading inside the tree's card. */
function Section({ label, tip }: { readonly label: string; readonly tip?: string }) {
  const heading = <Eyebrow>{label}</Eyebrow>;
  return (
    <View style={styles.section}>
      {tip ? <HeadingTip tip={tip}>{heading}</HeadingTip> : heading}
    </View>
  );
}

/** "Get there": the opponent's move before the entering move, with its share, then the entering move. */
function RouteRow({
  guide: { before, entering },
  here,
  onJump,
  previewing,
}: {
  readonly guide: Guide;
  readonly here: boolean;
  readonly onJump: (path: readonly Uci[]) => void;
  readonly previewing: Previewing;
}) {
  return (
    <View style={styles.routeRow}>
      <View style={styles.gutter} />
      <GuideRow
        mark={{ icon: 'return-down-forward', tip: 'Get there', tone: 'secondary' }}
        theirs={before}
        ours={entering}
        played={before}
        here={here}
        label={[
          'Get there',
          before && movePhrase(before),
          before && playedPhrase(before),
          movePhrase(entering),
        ]}
        onPress={() => onJump([])}
        previewing={previewing}
      />
    </View>
  );
}

/**
 * In Practice, one of the replies a run passes: its move and share, and its
 * progress mark. Nothing it reveals tells the learner's answer, so a mistake
 * reads as any other move.
 */
function BranchRow({
  reply: { move, mark, ...played },
  markSlot,
}: {
  readonly reply: Branch;
  readonly markSlot: boolean;
}) {
  return (
    <View
      style={styles.routeRow}
      accessible
      accessibilityLabel={rowLabel([movePhrase(move), playedPhrase(played)], { progress: mark })}
    >
      <View style={styles.gutter} />
      <View style={styles.row}>
        <View style={styles.mark} />
        <Text role="bodySm" numberOfLines={1} style={styles.moves} aria-hidden>
          <Notation>{movePhrase(move)}</Notation>
        </Text>
        <RowEnd played={played} progress={mark} markSlot={markSlot} />
      </View>
    </View>
  );
}

/** One of the opponent's replies as a row of the tree. */
function ReplyRow({
  reply,
  progress,
  markSlot,
  here,
  onJump,
  previewing,
  stepping,
  compact,
}: {
  readonly reply: GuideReply;
  readonly progress?: Mark;
  readonly markSlot: boolean;
  readonly here: boolean;
  readonly onJump: (path: readonly Uci[]) => void;
  readonly previewing: Previewing;
  readonly stepping?: Stepping;
  readonly compact: boolean;
}) {
  const { move, answer, cost, best, end } = reply;
  const mistake = cost !== undefined;
  return (
    <GuideRow
      mark={
        best
          ? { ...BEST_DEFENCE, tone: 'accent' }
          : mistake
            ? { icon: 'close', tip: mistakeTip(previewing.row(reply), answer), tone: 'danger' }
            : undefined
      }
      theirs={move}
      mistake={mistake}
      ours={answer}
      played={reply}
      best={best}
      cost={end === 'mate' ? undefined : cost}
      mates={end === 'mate'}
      progress={progress}
      markSlot={markSlot}
      here={here}
      compact={compact}
      label={[
        movePhrase(move),
        playedPhrase(reply),
        mistake && 'a mistake',
        best && 'the best defence',
        answer && `answered ${movePhrase(answer)}`,
        end === 'mate' && 'mate',
      ]}
      onPress={() => onJump(reply.path)}
      previewing={previewing}
      reply={reply}
      stepping={stepping}
    />
  );
}

type MarginMark = {
  readonly icon: IconName;
  readonly tip: string;
  readonly tone: 'secondary' | 'accent' | 'danger';
};

/**
 * A row of the guide: its margin mark, the opponent's move (red with "?"
 * where a mistake) and the learner's answer (green, "!" after a mistake),
 * then on the right the opponent move's share and any chips: "best", the
 * mistake's cost, # for mate. A mouse moving on it, a finger holding it or
 * keyboard focus previews it (`usePreviewPress`), until the mouse or focus
 * leaves the tree or the finger lifts.
 */
function GuideRow({
  mark,
  theirs,
  mistake,
  ours,
  played,
  best,
  cost,
  mates,
  progress,
  markSlot = false,
  here,
  compact,
  label,
  onPress,
  previewing,
  reply,
  stepping,
}: {
  readonly mark?: MarginMark;
  readonly theirs?: GuideMove;
  readonly mistake?: boolean;
  readonly ours?: GuideMove;
  /** How often the opponent's move is played. */
  readonly played?: CountedShare;
  readonly best?: boolean;
  readonly cost?: number;
  readonly mates?: boolean;
  /** The row's progress mark, in a slot at its end while any row has one (`markSlot`). */
  readonly progress?: Mark;
  readonly markSlot?: boolean;
  readonly here: boolean;
  readonly compact?: boolean;
  readonly label: readonly (string | false | undefined)[];
  readonly onPress: () => void;
  readonly previewing: Previewing;
  /** The reply the row is, which it previews; none for "Get there". */
  readonly reply?: GuideReply;
  /** A mistake's trap family, whose chip follows the moves (`FamilyChip`). */
  readonly stepping?: Stepping;
}) {
  const { color } = useTheme().theme.semantic;
  const { accent, danger, neutral } = color.tones;
  // A pressed row stays in view as the page shrinks around it, when the board's jump brings a card;
  // the row being played, as the board moves on into it.
  const [row, keepInView] = useKeepInView();
  const keepHere = useEffectEvent(keepInView);
  useEffect(() => {
    if (here) keepHere();
  }, [here]);
  const markColor = {
    secondary: color.textSecondary,
    accent: accent.text,
    danger: danger.text,
  };
  const previewPress = usePreviewPress(
    () => previewing.onPreview(reply),
    previewing.onPreviewEnd,
    previewing.previews(reply),
  );
  const press = () => {
    keepInView();
    onPress();
  };
  const [rowHinted, rowHintText] = useSpokenHint('Takes the board to this line');
  return (
    <ButtonWithControls
      ref={row}
      accessibilityLabel={rowLabel(label, {
        cost,
        progress,
        here,
        boards: stepping?.family.boards.length,
      })}
      {...rowHinted}
      // A screen reader reads the row as one control, the chip inside it with it: it steps as an action.
      accessibilityActions={stepping ? ROW_ACTIONS : undefined}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === NEXT_TRAP_BOARD) stepping?.onStep();
        else if (nativeEvent.actionName === 'activate') press();
      }}
      onPress={press}
      {...previewPress}
      style={({ hovered, pressed }) => [
        styles.row,
        compact && styles.compactRow,
        here && { boxShadow: `inset 3px 0 0 ${accent.solid}` },
        (hovered || pressed) && { backgroundColor: neutral.subtle },
      ]}
    >
      <View style={styles.mark} aria-hidden>
        {mark ? (
          <Tip tip={mark.tip}>
            <Icon name={mark.icon} size={14} color={markColor[mark.tone]} />
          </Tip>
        ) : null}
      </View>
      <View style={styles.movesAndChip}>
        <Text role="bodySm" numberOfLines={1} style={styles.movesBesideChip} aria-hidden>
          <MovePair theirs={theirs} mistake={mistake} ours={ours} />
        </Text>
        {stepping ? <FamilyChip {...stepping} /> : null}
      </View>
      <RowEnd played={played} progress={progress} markSlot={markSlot}>
        {best ? <Chip tone="accent">best</Chip> : null}
        {cost === undefined ? null : <Chip tone="danger">{`−${Math.round(cost * 100)}`}</Chip>}
        {mates ? (
          <Text role="caption" style={[styles.mate, { color: danger.text }]}>
            {MATE_MARK}
          </Text>
        ) : null}
      </RowEnd>
      {rowHintText}
    </ButtonWithControls>
  );
}

const NEXT_TRAP_BOARD = 'nextTrapBoard';
const ROW_ACTIONS = [
  { name: 'activate' },
  { name: NEXT_TRAP_BOARD, label: 'Next board with this trap' },
] as const;

/**
 * A mistake row's chip for its trap family: the punishing move as the
 * learner's notation writes it, its capture and check or mate included
 * ("♞xe4", "♛h2#"), and in its tooltip how many boards it is played on.
 * Pressing it shows the family's next board (`nextBoard`); it is solid while
 * the board shows one of them.
 */
function FamilyChip({ family: { key, boards }, shown, onStep }: Stepping) {
  const tip = `${sameTrap(boards.length)}${shown === undefined ? '' : `, board ${shown + 1} shown`}`;
  const [hinted, hintText] = useSpokenHint('Shows the next board with this trap');
  return (
    <Tip tip={tip}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tip}
        {...hinted}
        onPress={onStep}
        style={({ hovered, pressed }) => [styles.chip, (hovered || pressed) && styles.chipPointed]}
      >
        <Badge variant={shown === undefined ? 'soft' : 'solid'} tone="accent" size="sm">
          <Notation>{trapChipName(key)}</Notation>
        </Badge>
        {hintText}
      </Pressable>
    </Tip>
  );
}

const sameTrap = (boards: number) => `Same trap on ${boards} boards`;

/** How often the opponent plays a row's move, right after it in the row's label. */
function playedPhrase(played: CountedShare) {
  const text = spokenPlayed(played);
  return text && `played in ${text}`;
}

/** A row's label: `parts`, then the mistake's cost, its progress mark and whether the board is there. */
function rowLabel(
  parts: readonly (string | false | undefined)[],
  {
    cost,
    progress,
    here,
    boards,
  }: { cost?: number; progress?: Mark; here?: boolean; boards?: number },
) {
  return [
    ...parts,
    cost !== undefined && `gives away ${percent(cost)}`,
    boards !== undefined && sameTrap(boards),
    progress && SPOKEN_MARKS[progress],
    here && 'where the board is',
  ]
    .filter(Boolean)
    .join(', ');
}

/** A row's right end: the opponent move's share, any chips, then its progress mark's slot. */
function RowEnd({
  played,
  progress,
  markSlot,
  children,
}: {
  readonly played?: CountedShare;
  readonly progress?: Mark;
  readonly markSlot: boolean;
  readonly children?: ReactNode;
}) {
  const text = played && playedText(played);
  return (
    <View style={styles.end} aria-hidden>
      <OnceMark played={played} />
      {text === undefined ? null : (
        <Text role="caption" tone="secondary" style={styles.share}>
          {text}
        </Text>
      )}
      {children}
      {markSlot ? <MarkSlot mark={progress} /> : null}
    </View>
  );
}

/**
 * The opponent's move (red with "?" where a mistake) and the learner's
 * answer (green, "!" after a mistake), inside a line of text, `between` them.
 */
function MovePair({
  theirs,
  mistake = false,
  between = ' ',
  ours,
}: {
  readonly theirs?: GuideMove;
  readonly mistake?: boolean;
  readonly between?: string;
  readonly ours?: GuideMove;
}) {
  const { danger, success } = useTheme().theme.semantic.color.tones;
  // Spans in the text around them, whose role they keep: a row's, or a list caption's.
  return (
    <>
      {theirs ? (
        <RNText style={mistake && { color: danger.text }}>
          <Notation>{`${movePhrase(theirs)}${mistake ? '?' : ''}`}</Notation>
        </RNText>
      ) : null}
      {theirs && ours ? between : null}
      {ours ? (
        <RNText style={{ color: success.text }}>
          <Notation>{`${moveInLine(ours, !theirs)}${mistake ? '!' : ''}`}</Notation>
        </RNText>
      ) : null}
    </>
  );
}

/** A small chip on a row's right. */
function Chip({
  tone,
  children,
}: {
  readonly tone: 'accent' | 'danger';
  readonly children: string;
}) {
  return (
    <Badge variant="soft" tone={tone} size="sm">
      {children}
    </Badge>
  );
}

/**
 * A move of a line: White's numbered, Black's bare after White's
 * ("6.Bg5 Nxe4"), and numbered where it `starts` the line.
 */
const moveInLine = (move: GuideMove, starts: boolean) =>
  starts || move.ply % 2 === 1 ? movePhrase(move) : move.san;

/** A move as the scoresheet names it: "6.Bg5", "5…Bc5". */
const movePhrase = ({ san, ply }: GuideMove) => shownMove(san, ply);

/**
 * A set-up's line as cause and effect, for its row in the list: the
 * opponent's move before it with its share, the entering move, then its
 * likeliest mistake with its share and the learner's answer, # where that
 * line mates, and "+n" for its other mistakes there. It wraps, so the
 * mistake always shows. Example: "after 5.d3 36%: 5…Bc5 · 6.Bg5? 15% Nxe4! #",
 * on a phone's narrow row "5.d3 36% 5…Bc5 · …". Two moves or more from the
 * board, it leads with its `way` there instead: "3…Nc6 – 5.d3 36% Bc5 · …",
 * the dash for the moves between. As the board walks there (`walk`), each
 * move it has played brightens, the one it shows marked.
 */
export function GuideCaption({
  guide: { before, entering, cause },
  way,
  walk,
  compact,
}: {
  readonly guide: GuideOutline;
  readonly way?: readonly RouteWord[];
  readonly walk?: Walked;
  readonly compact: boolean;
}) {
  const { danger } = useTheme().theme.semantic.color.tones;
  return (
    <Text role="caption" tone="secondary" style={styles.cause}>
      {way ? (
        <RouteWay way={way} walk={walk} before={before} />
      ) : (
        <>
          {before ? (
            <>
              {compact ? null : 'after '}
              <Notation>{movePhrase(before)}</Notation>
              {before.share === undefined ? null : ` ${playedText(before)}`}
              {compact ? ' ' : ': '}
            </>
          ) : null}
          <WalkedWord nth={1} walk={walk}>
            {movePhrase(entering)}
          </WalkedWord>
        </>
      )}
      {cause ? (
        <>
          {' · '}
          <MovePair
            theirs={cause.reply.move}
            mistake
            between={cause.reply.share === undefined ? ' ' : ` ${playedText(cause.reply)} `}
            ours={cause.reply.answer}
          />
          {cause.mates ? (
            <RNText style={[styles.mate, { color: danger.text }]}>{` ${MATE_MARK}`}</RNText>
          ) : null}
          {cause.more ? ` +${cause.more}` : null}
        </>
      ) : null}
    </Text>
  );
}

/**
 * The way from the board to a set-up, as its row's caption says it: the moves
 * the board stops at, a dash for those it skips, and the share of the one
 * `before` the last. Each lights up as the board gets there (`walk`).
 */
export function RouteWay({
  way,
  walk,
  before,
}: {
  readonly way: readonly RouteWord[];
  readonly walk?: Walked;
  readonly before?: CountedShare;
}) {
  return way.map(({ nth, move }, n) => (
    <Fragment key={nth}>
      {n ? ' ' : null}
      <WalkedWord nth={nth} walk={walk}>
        {move ? moveInLine(move, !way[n - 1]?.move) : '–'}
      </WalkedWord>
      {n === way.length - 2 && before?.share !== undefined ? ` ${playedText(before)}` : null}
    </Fragment>
  ));
}

/**
 * The word for a route's `nth` move, brighter once the board's `walk` has
 * played it and marked while the board shows it: not by an underline, which
 * Android leaves out of words that change at the same size
 * (facebook/react-native#58847).
 */
function WalkedWord({
  nth,
  walk,
  children,
}: {
  readonly nth: number;
  readonly walk?: Walked;
  readonly children: string;
}) {
  const { color } = useTheme().theme.semantic;
  const showing = walk && !walk.settled && nth === walk.shown;
  return (
    <RNText
      style={
        walk &&
        (walk.settled || nth <= walk.shown) && {
          color: color.textPrimary,
          backgroundColor: showing ? color.tones.accent.subtle : undefined,
        }
      }
    >
      <Notation>{children}</Notation>
    </RNText>
  );
}

/** What a screen reader is told of the way to a set-up: the move that starts it from the board, always the first word. */
export const spokenWay = ([first]: readonly RouteWord[]) => `from here ${movePhrase(first.move!)}`;

/** What a screen reader is told of `GuideCaption`: the likeliest mistake, after the move before the set-up where they played that once. */
export const spokenCause = ({ before, cause }: GuideOutline) =>
  [
    before && playedOnce(before) && `after ${movePhrase(before)}, ${playedPhrase(before)}`,
    cause && `likeliest mistake ${movePhrase(cause.reply.move)}`,
  ]
    .filter(Boolean)
    .join(', ');

const ROW_PAD = 7;

/** A row's moves, set in the move font, shrinking to an ellipsis. */
const moveText = { minWidth: 0, fontFamily: fonts.mono };

const styles = StyleSheet.create({
  guide: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 38 },
  title: { flex: 1, minWidth: 0 },
  titleMarks: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'absolute',
    top: 0,
    right: 0,
    height: lineHeightOf('caption'),
  },
  idea: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  ideaText: { flex: 1, minWidth: 0 },
  meter: { width: 44, gap: 3 },
  card: { overflow: 'hidden', paddingVertical: 6, paddingRight: 6 },
  // In the height a wide panel gives it, shrinking to fit.
  fill: { flexShrink: 1, minHeight: 0 },
  section: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 },
  noTrap: { paddingHorizontal: 14, paddingVertical: ROW_PAD },
  routeRow: { flexDirection: 'row' },
  gutter: { width: FOLD_TOGGLE },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: ROW_PAD,
    paddingRight: 8,
    borderRadius: 6,
    outlineOffset: -2,
  },
  compactRow: { minHeight: 36 },
  mark: { width: 18, alignItems: 'center' },
  moves: { ...moveText, flex: 1 },
  movesAndChip: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  movesBesideChip: { ...moveText, flexShrink: 1 },
  chip: { borderRadius: 999, flexShrink: 0 },
  chipPointed: { opacity: 0.8 },
  end: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  share: { fontFamily: fonts.mono },
  mate: { fontWeight: '600' },
  cause: { fontFamily: fonts.mono },
});
