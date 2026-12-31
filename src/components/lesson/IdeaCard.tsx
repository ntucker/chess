import { a11yState, Badge, Button, Pressable, Stack, Text, useTheme } from '@reactive/silk-native';
import { Fragment, type ComponentProps, type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Tone } from '@/board/drawing';
import { hovers, keyboardFocused } from '@/pointing';
import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { opensUrl } from '@/components/ExternalLink';
import { Notation } from '@/components/Notation';
import { verdictText, type VerdictWords } from '@/components/QualityBadge';
import { Tip } from '@/components/Tip';
import { Transport } from '@/components/Transport';
import type { Color } from '@/game/replay';
import { ideaTone } from '@/lesson/drawings';
import type { PlayedBack } from '@/lesson/guidance';
import {
  AI_MODELS,
  type AiWriter,
  clockTime,
  creditedWriter,
  type Evaluation,
  momentUrl,
  type VideoMoment,
} from '@/lesson/lesson';
import { facingHeading } from '@/lesson/facing';
import type { BoardIdea, BoardNote } from '@/lesson/mistakes';
import type { Playback, Playing } from '@/lesson/usePlayback';
import type { NotePlace } from '@/lesson/view';
import { toneColors } from '@/theme/drawingTones';
import { type Density, useAppearInView } from '@/theme/Narrow';
import { fonts } from '@/theme/theme';

import { GuideName } from './GuideName';
import { NoteText } from './NoteText';
import { Icon } from '@/components/Icon';

interface Props {
  readonly title: string;
  /** Where the move previewed leads, which a compact card's lead names after `title`. */
  readonly leadsTo?: string;
  /**
   * A note on another move than the last names it (`NotePlace.lead`), which leads its words:
   * Practice shows a note that named the learner's next move once it's
   * played (`GiveawayNote`), and a drawn note shows where its move was
   * played in another order (`playedLastElsewhere`).
   */
  readonly notes: readonly NotePlace[];
  /** What the card says when it has no notes, in place of a hint to point at a move. */
  readonly empty?: string;
  /** The learner's side: a note's kind takes its color from the board's drawings. */
  readonly learner: Color;
  /** Plays a note's plan, line or trap through on the board. */
  readonly playback: Playback;
  /** The notes whose ideas draw on the board when pointed at. */
  readonly pointable: readonly BoardNote[];
  /** The note pointed at, whose ideas the board draws. */
  readonly pointed?: BoardNote;
  /** The learner points at a note that draws on the board. */
  readonly onPoint: (note: BoardNote) => void;
  /** The learner lets a note go: the mouse leaves it, or a second tap. */
  readonly onLeave: (note: BoardNote) => void;
  /** The mouse comes onto the card at `time` (its event's time stamp). */
  readonly onReach: (time: number) => void;
  /**
   * `compact`, a phone's pane: the title leads the first note's words in
   * the accent's italic, and the notes go without their rule, as a hairline
   * beside the pane stands in for it. `comfortable`: the title heads the
   * card, and each note has its rule.
   */
  readonly density: Density;
}

/**
 * What the guide says about the position, or about the move being previewed:
 * each note's kind, its sentence, the study's own words behind "More", the
 * study's verdict, a play-through for a plan, a line or a trap, and a mark
 * naming the AI model that wrote it where no guide explains the move, each
 * under its guide's title where several speak, or one of the other side's (`facingHeading`). A note
 * whose idea is on the board, pointed at or playing back, lights its rule in
 * that idea's color.
 */
export function IdeaCard({
  title,
  leadsTo,
  notes,
  empty = 'No notes here. Point at a move to see what it aims for.',
  learner,
  playback,
  pointable,
  pointed,
  onPoint,
  onLeave,
  onReach,
  density,
}: Props) {
  const labelled = useLabelled();
  const compact = density === 'compact';
  // "If ♞f6 (Masi Variation):", before the first note's words.
  const lead = compact ? <Lead>{`${title}${leadsTo ? ` (${leadsTo})` : ''}: `}</Lead> : undefined;
  // With no notes the card names the move itself ("No notes on g6"), so leads only to say where it goes.
  const emptyLead = leadsTo ? lead : undefined;
  // The other side's guides always have a heading: their "you" is the other player.
  const headed = notes.some(({ lesson }) => lesson.facing || lesson.id !== notes[0].lesson.id);
  return (
    <Stack
      style={compact ? undefined : labelled}
      onPointerEnter={({ nativeEvent, timeStamp }) => {
        if (hovers(nativeEvent.pointerType)) onReach(timeStamp);
      }}
    >
      {compact ? null : <Eyebrow>{title}</Eyebrow>}
      {notes.length ? (
        <View>
          {notes.map((shown, index) => (
            <Fragment key={shownNoteKey(shown)}>
              {!headed || shown.lesson.id === notes[index - 1]?.lesson.id ? null : (
                <GuideName style={[index > 0 && styles.nextGuide, compact && styles.compactGuide]}>
                  {shown.lesson.facing ? facingHeading(shown.lesson) : shown.lesson.title}
                </GuideName>
              )}
              <NoteView
                shown={shown}
                learner={learner}
                playback={playback}
                pointable={pointable.includes(shown.note)}
                pointed={shown.note === pointed}
                onPoint={onPoint}
                onLeave={onLeave}
                lead={
                  // A compact card's title, then the move notes from an earlier card were on, once.
                  <>
                    {index === 0 ? lead : null}
                    {shown.lead !== notes[index - 1]?.lead ? noteLead(shown.lead) : null}
                  </>
                }
                density={density}
              />
            </Fragment>
          ))}
        </View>
      ) : (
        <Text role="bodySm" tone="secondary">
          {emptyLead}
          <Notation>{empty}</Notation>
        </Text>
      )}
    </Stack>
  );
}

/** "On 4.Bxc6:", leading the words of a note from an earlier card, the move it was on. */
const noteLead = (words: string | undefined) => (words ? <Lead>{`${words}: `}</Lead> : undefined);

/** A compact card's title, leading a note's words: the accent's italic, a little larger than them. */
function Lead({ children }: { readonly children: string }) {
  const { theme } = useTheme();
  return (
    <Text style={[styles.lead, { color: theme.semantic.color.tones.accent.text }]}>
      <Notation>{children}</Notation>
    </Text>
  );
}

/**
 * What the idea card says for a move pointed at that has no notes: that it
 * has none, and Stockfish's verdict on it when there is one.
 * Example: "No notes on g6. Stockfish: Inaccuracy, 0.6 pawns worse for you."
 */
export const noNotesText = (san: string, verdict?: VerdictWords) =>
  `No notes on ${san}.${verdict ? ` ${verdictText(verdict)}.` : ''}`;

/** What stands in the idea card's place where it has nothing to show: a heading, as the card's, over `detail`. */
export function IdeaAside({ title, detail }: { readonly title: string; readonly detail: string }) {
  const labelled = useLabelled();
  return (
    <Stack style={labelled}>
      <Eyebrow>{title}</Eyebrow>
      <Text role="body" tone="secondary">
        {detail}
      </Text>
    </Stack>
  );
}

/**
 * A React key for `shown` in a list of notes, which follows the note (`NoteView` keeps whether it
 * is expanded): its whole content, since two notes may share a text, and where it stands.
 */
export const shownNoteKey = ({ note, before, after }: NotePlace) =>
  `${JSON.stringify(note)}|${before ?? ''}|${after}`;

/**
 * The guide's note on a mistake whose punishment landed, with its
 * play-through, for a card of its own (a trap's, or a cue's): its
 * ideas are about the position before the mistake, so pointing draws
 * nothing, and it keeps its rule on a phone too.
 */
export function PastNote(
  props: Pick<ComponentProps<typeof NoteView>, 'shown' | 'learner' | 'playback'>,
) {
  return (
    <NoteView
      {...props}
      pointable={false}
      pointed={false}
      density="comfortable"
      onPoint={() => undefined}
      onLeave={() => undefined}
    />
  );
}

export function NoteView({
  shown,
  learner,
  playback,
  pointable,
  pointed,
  onPoint,
  onLeave,
  lead,
  density,
}: {
  readonly shown: NotePlace;
  readonly learner: Color;
  readonly playback: Playback;
  readonly pointable: boolean;
  readonly pointed: boolean;
  readonly onPoint: (note: BoardNote) => void;
  readonly onLeave: (note: BoardNote) => void;
  /** What leads the note's words: a compact card's title. */
  readonly lead?: ReactNode;
  readonly density: Density;
}) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const { note } = shown;
  const [more, setMore] = useState(false);
  // The note's first drawn idea, which names its kind; none for text or a verdict alone.
  const drawn = note.ideas?.find((idea) => idea.type !== 'evaluation');
  const verdict = note.ideas?.find((idea) => idea.type === 'evaluation')?.value;
  const playing = playback.playing?.note === note ? playback.playing : undefined;
  const original = note.original && note.original !== note.text ? note.original : undefined;
  const playable = playback.playable(shown);
  const writer = creditedWriter(note);
  // The idea on the board, whose color lights the rule: the one playing back,
  // or while pointed at, the note's first.
  const litIdea = playing ? playing.idea : pointed ? drawn : undefined;
  const point = () => {
    if (pointable && !pointed) onPoint(note);
  };
  // Keyboard focus on its buttons points at it too; the panel ends it. Focus
  // from a tap or click on a button doesn't, so Play keeps the pointing it
  // started from: the pointer has its own rules.
  const focus = (event: unknown) => {
    if (keyboardFocused(event)) point();
  };
  const compact = density === 'compact';
  const heading =
    drawn || verdict ? (
      <View style={styles.heading}>
        {drawn ? <KindTag label={KINDS[drawn.type]} tone={ideaTone(drawn, learner)} /> : <View />}
        {verdict ? <Verdict value={verdict} /> : null}
      </View>
    ) : null;
  // In a compact card a verdict with no kind beside it goes below the words, which come first.
  const verdictBelow = compact && !drawn && Boolean(verdict);

  return (
    <Stack
      gap="2"
      onPointerEnter={({ nativeEvent }) => {
        if (hovers(nativeEvent.pointerType)) point();
      }}
      onPointerLeave={({ nativeEvent }) => {
        // Whether lit or not: a switch may hide the ideas of the note pointed at.
        if (hovers(nativeEvent.pointerType)) onLeave(note);
      }}
      // Only the web has keyboard focus here.
      onFocus={process.env.EXPO_OS === 'web' ? focus : undefined}
      style={[
        styles.note,
        compact && styles.compactNote,
        {
          borderTopRightRadius: theme.semantic.radius.sm,
          borderBottomRightRadius: theme.semantic.radius.sm,
        },
        litIdea
          ? {
              borderColor: toneColors[ideaTone(litIdea, learner)],
              backgroundColor: color.tones.neutral.subtle,
            }
          : // A compact note's rule shows only while its idea is on the board.
            { borderColor: compact ? 'transparent' : color.tones.accent.solid },
      ]}
    >
      <Stack
        gap="2"
        // On a touch screen a tap on the note's words points at it, and another
        // lets it go, so the candidates' arrows come back. Its buttons don't
        // toggle it, so Play keeps the pointing it started from. A scroll
        // cancels the pointer, so it points at nothing.
        onPointerUp={({ nativeEvent }) => {
          if (hovers(nativeEvent.pointerType)) return;
          if (pointed) onLeave(note);
          else point();
        }}
      >
        {verdictBelow ? null : heading}
        <NoteText shown={shown} learner={learner} lead={lead} density={density} />
        {verdictBelow ? heading : null}
        {more && original ? (
          <Text role="bodySm" tone="secondary" style={compact && styles.original}>
            {original}
          </Text>
        ) : null}
      </Stack>
      {original || playable || writer || note.watch ? (
        <View style={styles.actions}>
          {playing ? (
            <PlayingControls playing={playing} goto={playback.goto} stop={playback.stop} />
          ) : playable ? (
            <Button
              size="sm"
              variant="soft"
              tone="accent"
              accessibilityLabel={PLAY[playable]}
              onPress={() => playback.play(shown)}
            >
              <Icon name="play" size={13} />
              {` ${compact ? PLAY_SHORT[playable] : PLAY[playable]}`}
            </Button>
          ) : null}
          {original ? (
            // A compact card's is a small mark; its label says what it opens.
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={compact ? 'The study’s words' : undefined}
              {...a11yState({ expanded: more })}
              onPress={() => setMore(!more)}
              style={compact ? styles.wordsButton : styles.more}
            >
              {compact ? (
                <Icon
                  name="reader-outline"
                  size={18}
                  color={more ? color.tones.accent.text : color.textSecondary}
                />
              ) : (
                <Text role="caption" tone="secondary" style={styles.moreText}>
                  {more ? 'Less' : 'The study’s words'}
                </Text>
              )}
            </Pressable>
          ) : null}
          {note.watch ? <WatchLink moment={note.watch} /> : null}
          {writer ? <ModelMark writer={writer} /> : null}
        </View>
      ) : null}
    </Stack>
  );
}

const MODEL_ICON = 14;
const MODEL_PAD = 4;
export const MODEL_MARK_WIDTH = MODEL_ICON + 2 * MODEL_PAD;

/** What a `ModelMark` credits a model with, as its tooltip starts: a move's note, or a set-up's name, idea or both. */
const CREDITS = {
  note: { wrote: 'Generated', about: 'move' },
  name: { wrote: 'Name generated', about: 'set-up' },
  idea: { wrote: 'Idea generated', about: 'set-up' },
  'name and idea': { wrote: 'Name and idea generated', about: 'set-up' },
};

/** The AI (`writer`) that generated `what`, as a small mark whose tooltip names it, its effort where known, and that no guide explains the move or set-up. */
export function ModelMark({
  writer: { model, effort },
  what = 'note',
}: {
  readonly writer: AiWriter;
  readonly what?: keyof typeof CREDITS;
}) {
  const { theme } = useTheme();
  const by = `${AI_MODELS[model]}${effort ? ` at ${effort} effort` : ''}`;
  const { wrote, about } = CREDITS[what];
  const tip = `${wrote} by ${by}. No guide explains this ${about}.`;
  return (
    <Tip tip={tip} style={styles.model}>
      <Icon name="sparkles" size={MODEL_ICON} color={theme.semantic.color.textSecondary} />
    </Tip>
  );
}

/** Opens the video the note comes from where it explains the note, showing that moment's time. */
function WatchLink({ moment }: { readonly moment: VideoMoment }) {
  const time = clockTime(moment.at);
  return (
    <Button
      {...opensUrl(momentUrl(moment))}
      size="sm"
      variant="ghost"
      accessibilityRole="link"
      accessibilityLabel={`Watch on YouTube from ${time}`}
    >
      <Icon name="videocam-outline" size={14} />
      {` ${time}`}
    </Button>
  );
}

/** Steps through the idea playing on the board, with where it stands and a way out. */
function PlayingControls({
  playing: { step, steps },
  goto,
  stop,
}: {
  readonly playing: Playing;
} & Pick<Playback, 'goto' | 'stop'>) {
  const { theme } = useTheme();
  // They stand taller than the Play button they replace, which may be at the pane's foot.
  const [row, onLayout] = useAppearInView();
  return (
    <View ref={row} onLayout={onLayout} style={styles.playing}>
      <Transport ply={step} total={steps - 1} onGoto={goto} />
      <View style={styles.progress}>
        <Text role="caption" tone="secondary" style={styles.count}>
          {step === 0 ? 'Start' : `${step} of ${steps - 1}`}
        </Text>
        <Button size="sm" variant="ghost" accessibilityLabel="Back to the game" onPress={stop}>
          <Icon name="close" size={18} color={theme.semantic.color.textPrimary} />
        </Button>
      </View>
    </View>
  );
}

/** The kind of idea a note teaches, named and colored as the board draws it. */
function KindTag({ label, tone }: { readonly label: string; readonly tone: Tone }) {
  return (
    <View style={styles.kind}>
      <View style={[styles.dot, { backgroundColor: toneColors[tone] }]} />
      <Eyebrow>{label}</Eyebrow>
    </View>
  );
}

/** The study's verdict on the position: its glyph and a few words. */
function Verdict({ value }: { readonly value: Evaluation }) {
  const { glyph, words } = VERDICTS[value];
  return (
    <Badge
      variant="outline"
      size="sm"
      accessible
      accessibilityLabel={`The study's verdict: ${words}`}
    >
      {`${glyph}  ${words}`}
    </Badge>
  );
}

/** The play-through button of each kind that plays back. */
const PLAY: Readonly<Record<PlayedBack['type'], string>> = {
  plan: 'Play the plan',
  line: 'Play the line',
  trap: 'Play the trap',
};

/** The same, on a compact card's small control beside its play mark. */
const PLAY_SHORT: Readonly<Record<PlayedBack['type'], string>> = {
  plan: 'Plan',
  line: 'Line',
  trap: 'Trap',
};

/** Each kind's name. */
const KINDS: Readonly<Record<Exclude<BoardIdea['type'], 'evaluation'>, string>> = {
  purpose: 'What it does',
  pressure: 'Pressure',
  plan: 'Plan',
  threat: 'Threat',
  trap: 'Trap',
  line: 'Line',
  structure: 'Pawn structure',
  imbalance: 'Imbalance',
};

const VERDICTS: Readonly<Record<Evaluation, { glyph: string; words: string }>> = {
  equal: { glyph: '=', words: 'Equal' },
  whiteSlightly: { glyph: '⩲', words: 'White a little better' },
  whiteClearly: { glyph: '±', words: 'White better' },
  whiteWinning: { glyph: '+−', words: 'White winning' },
  blackSlightly: { glyph: '⩱', words: 'Black a little better' },
  blackClearly: { glyph: '∓', words: 'Black better' },
  blackWinning: { glyph: '−+', words: 'Black winning' },
};

const styles = StyleSheet.create({
  // Each note carries its piece of the rule, so a pointed one can light its own.
  note: {
    borderLeftWidth: 2,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 8,
  },
  // Its rule's room stays, so a lit note doesn't shift its words.
  compactNote: { paddingLeft: 8, paddingRight: 4, paddingVertical: 4 },
  nextGuide: { paddingTop: 12 },
  // Lines up with a compact note's words, past its rule.
  compactGuide: { paddingLeft: 10 },
  lead: { fontFamily: fonts.displayItalic, fontSize: 16 },
  // The study's own words, in the serif, as the lead.
  original: { fontFamily: fonts.display, fontSize: 16, lineHeight: 23 },
  wordsButton: { padding: 6 },
  // A pane too narrow for the kind and the verdict side by side puts the verdict under the kind.
  heading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    rowGap: 4,
  },
  kind: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  more: { paddingVertical: 4 },
  moreText: { textDecorationLine: 'underline' },
  // The model's mark keeps to the row's far end, after any buttons.
  model: { marginLeft: 'auto', padding: MODEL_PAD },
  // A pane too narrow for one row puts the count and the way out under the stepper.
  playing: {
    flexDirection: 'row',
    flexShrink: 1,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 4,
  },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  count: { minWidth: 48 },
});
