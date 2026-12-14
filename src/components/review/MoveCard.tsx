import { Pressable, Stack, Surface, Text, useTheme } from '@reactive/silk-native';
import { type Href, Link } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ReviewQuality } from '@/analysis/quality';
import { hovers } from '@/board/pointer';
import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { PointingArea } from '@/components/lesson/PointingArea';
import { onPlainPress, usePushUnlessNavigating } from '@/components/navigation';
import { Notation } from '@/components/Notation';
import { qualityTip, TippedBadge } from '@/components/QualityBadge';
import { useSpokenHint } from '@/components/SpokenHint';
import { InfoMark, Tip } from '@/components/Tip';
import type { Uci } from '@/lesson/lesson';
import type { ComparedMove, Comparison } from '@/review/comparison';
import { type Answer, ANSWER_OWNERS, type GuideAnswer, type Try } from '@/review/retry';
import type { GuideMove, GuideStep } from '@/review/theory';
import { fonts } from '@/theme/theme';
import { Icon } from '@/components/Icon';

interface Props {
  /** Whose move it is: the learner's, or the opponent's. */
  readonly whose: 'yours' | 'theirs';
  readonly comparison: Comparison;
  /** The move played's label, once it has one. */
  readonly quality?: ReviewQuality;
  /** What the label says of this move, after its rule: "Here: 26%." */
  readonly qualityDetail?: string;
  /**
   * Whether Stockfish's moves stay hidden (`Moment.hidden`): until a retry
   * passes or Show best, or until the move is judged.
   */
  readonly hidden?: 'until retry' | 'until judged';
  /** The learner's tries at this move, oldest first. */
  readonly tries?: readonly Try[];
  /** The answer, once revealed: the guide's move gets a line naming it, with "Practice this line". */
  readonly guide?: Answer;
  /** Once revealed, where "Play on from here" goes: the game's page, with the corrected line. */
  readonly playOn?: Href;
  /** The move against the lesson's guide, where there is one to compare with. */
  readonly theory?: MoveTheory;
  /** The row previewed on the board. */
  readonly pointed?: Uci;
  /** The learner points at a row, or at none. */
  readonly onPoint: (uci?: Uci) => void;
}

/** A move against the lesson's guide (`gameTheory`). */
export interface MoveTheory {
  /** Whether it is one of the guide's moves, left the guide, or came after the guide. */
  readonly step: GuideStep;
  /** The guide's moves in the position it was played in. */
  readonly moves: readonly GuideMove[];
  /** Past the guide (`out`): where the game stopped following it (`departureWords`), and going there. */
  readonly departure?: { readonly text: string; readonly onGo?: () => void };
}

/**
 * The move shown, as cards: the move played, with its label; the learner's
 * tries at it; the guide's moves in the same position, or where the game
 * stopped following it; and Stockfish's other top moves from the same
 * position, or "Other moves hidden" until a retry passes (which hides the
 * guide's moves too). Each says how it changes the
 * position for the learner. Pointing at a row (the mouse moving over it,
 * keyboard focus, or a tap) previews its move on the board; the mouse or
 * focus leaving the cards ends the preview (`PointingArea`).
 */
export function MoveCard({
  whose,
  comparison,
  quality,
  qualityDetail,
  hidden,
  tries = [],
  guide,
  playOn,
  theory,
  pointed,
  onPoint,
}: Props) {
  const labelled = useLabelled();
  const { played, others } = comparison;
  const tip = quality && qualityTip(quality, qualityDetail);
  const guideMove = guide?.guide;
  const left = theory?.step === 'left';
  return (
    <PointingArea onLeave={() => onPoint(undefined)}>
      <Stack gap="4">
        <Stack style={labelled}>
          <Eyebrow>{whose === 'yours' ? 'Your move' : 'Their move'}</Eyebrow>
          <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
            <Row
              move={played}
              badge={
                <>
                  {quality && tip ? (
                    <TippedBadge quality={quality} size={BADGE_SIZE} tip={tip} />
                  ) : null}
                  {left ? <LeftMark /> : null}
                </>
              }
              spoken={[tip, left && LEFT_TIP].filter(Boolean).join(' ')}
              pointed={pointed === played.uci}
              onPoint={onPoint}
            />
            {hidden ? <HiddenRow until={hidden} /> : null}
          </Surface>
        </Stack>
        {tries.length ? (
          <Stack style={labelled}>
            <Eyebrow>Your tries</Eyebrow>
            <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
              {tries.map((tried, n) => (
                <TryRow
                  // A move tried twice is two rows.
                  key={`${n} ${tried.uci}`}
                  tried={tried}
                  pointed={pointed === tried.uci}
                  onPoint={onPoint}
                />
              ))}
            </Surface>
          </Stack>
        ) : null}
        {theory && !hidden ? (
          <GuideMoves theory={theory} played={played.uci} pointed={pointed} onPoint={onPoint} />
        ) : null}
        {!hidden && others.length ? (
          <Stack style={labelled}>
            <Eyebrow>{"Stockfish's moves"}</Eyebrow>
            <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
              {others.map((move) => (
                <Row key={move.uci} move={move} pointed={pointed === move.uci} onPoint={onPoint} />
              ))}
            </Surface>
          </Stack>
        ) : null}
        {guideMove ? (
          <GuideLine
            san={guide.san}
            quality={guideMove.quality}
            note={guideMove.note}
            practice={guideMove.practice}
          />
        ) : null}
        {playOn ? <PlayOn href={playOn} /> : null}
      </Stack>
    </PointingArea>
  );
}

/** A try's row: its label once judged, and how it changes the position. */
function TryRow({
  tried,
  pointed,
  onPoint,
}: {
  readonly tried: Try;
  readonly pointed: boolean;
  readonly onPoint: (uci?: Uci) => void;
}) {
  if (tried.status !== 'judged') {
    const status = tried.status === 'waiting' ? 'Checking…' : "Couldn't be checked";
    return (
      <Row
        move={{
          ...tried,
          change: { label: tried.status === 'waiting' ? '…' : '–', description: status },
        }}
        spoken={status}
        pointed={pointed}
        onPoint={onPoint}
      />
    );
  }
  const tip = qualityTip(tried.quality);
  return (
    <Row
      move={tried}
      badge={<TippedBadge quality={tried.quality} size={BADGE_SIZE} tip={tip} />}
      spoken={tip}
      pointed={pointed}
      onPoint={onPoint}
    />
  );
}

/** Stands in for Stockfish's moves until a retry passes or Show best is pressed, or the move is judged. */
function HiddenRow({ until }: { readonly until: NonNullable<Props['hidden']> }) {
  const { theme } = useTheme();
  const muted = theme.semantic.color.textSecondary;
  return (
    <Tip
      tip={
        until === 'until retry'
          ? "Retry, or press Show best, to see Stockfish's moves"
          : "Stockfish's moves show once this move is judged"
      }
    >
      <View style={[styles.row, styles.hidden]}>
        <Icon name="eye-off-outline" size={16} color={muted} />
        <Text role="caption" tone="secondary">
          Other moves hidden
        </Text>
      </View>
    </Tip>
  );
}

const LEFT_TIP = 'Left the guide here.';

/** Marks the move played as the one that left the guide. */
function LeftMark() {
  return (
    <Tip tip={LEFT_TIP}>
      <InfoMark name={LEFT_ICON} size={BADGE_SIZE} />
    </Tip>
  );
}

/** The mark of leaving the guide: a turn off the line. */
const LEFT_ICON = 'return-down-forward';

/**
 * The guide's moves where the move was played, the one played checked, each
 * with its book label, a mark on the mistakes the guide knows, and its note
 * as a tooltip; past the guide, a row naming where the game left it, which
 * goes there.
 */
function GuideMoves({
  theory: { moves, departure },
  played,
  pointed,
  onPoint,
}: {
  readonly theory: MoveTheory;
  readonly played: Uci;
  readonly pointed?: Uci;
  readonly onPoint: (uci?: Uci) => void;
}) {
  const labelled = useLabelled();
  if (!moves.length && !departure) return null;
  return (
    <Stack style={labelled}>
      <Eyebrow>{"The guide's moves"}</Eyebrow>
      <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
        {moves.map((move) => (
          <Row
            key={move.uci}
            move={move}
            badge={<GuideMarks move={move} played={move.uci === played} />}
            spoken={guideSpoken(move, move.uci === played)}
            pointed={pointed === move.uci}
            onPoint={onPoint}
          />
        ))}
        {!moves.length && departure ? <DepartureRow {...departure} /> : null}
      </Surface>
    </Stack>
  );
}

const PLAYED_TIP = 'Played in the game.';
const MISTAKE_TIP = 'A mistake the guide marks: it shows how to punish it.';

/** A guide move's marks: its book label, a mistake's, its note, and a check where it was played. */
function GuideMarks({ move, played }: { readonly move: GuideMove; readonly played: boolean }) {
  const { theme } = useTheme();
  return (
    <>
      {move.label ? (
        <TippedBadge quality={move.label} size={BADGE_SIZE} tip={qualityTip(move.label)} />
      ) : null}
      {move.mistake ? <TippedBadge quality="mistake" size={BADGE_SIZE} tip={MISTAKE_TIP} /> : null}
      {move.note ? (
        <Tip tip={move.note}>
          <InfoMark name="reader-outline" size={BADGE_SIZE} />
        </Tip>
      ) : null}
      {played ? (
        <Tip tip={PLAYED_TIP}>
          <Icon name="checkmark" size={BADGE_SIZE} color={theme.semantic.color.tones.accent.text} />
        </Tip>
      ) : null}
    </>
  );
}

/** What a guide move's row says to screen readers beside its move: its marks' tips. */
const guideSpoken = (move: GuideMove, played: boolean) =>
  [
    move.label && qualityTip(move.label),
    move.mistake && MISTAKE_TIP,
    move.note,
    played && PLAYED_TIP,
  ]
    .filter(Boolean)
    .join(' ');

/** Past the guide: where the game stopped following it, as a row that goes there. */
export function DepartureRow({ text, onGo }: NonNullable<MoveTheory['departure']>) {
  const { theme } = useTheme();
  const muted = theme.semantic.color.textSecondary;
  const words = (
    <View style={[styles.row, styles.hidden]}>
      <Icon name={LEFT_ICON} size={16} color={muted} />
      <Text role="body" tone="secondary" style={onGo && styles.link}>
        <Notation>{text}</Notation>
      </Text>
    </View>
  );
  if (!onGo) return words;
  return (
    <Pressable accessibilityRole="button" accessibilityHint="Goes to that move" onPress={onGo}>
      {words}
    </Pressable>
  );
}

/**
 * The guide's move, once revealed where the learner left the guide: its
 * badge (the guide's own, or an opportunity's), its name with the lesson's
 * idea note as the tooltip, and a link that opens the lesson on that line.
 */
function GuideLine({
  san,
  quality,
  note,
  practice,
}: { readonly san: string } & Omit<GuideAnswer, 'uci'>) {
  const named = (
    <Text role="body">
      <Notation>{`${san} is ${ANSWER_OWNERS[quality].within} move.`}</Notation>
    </Text>
  );
  return (
    <View style={styles.guide}>
      <TippedBadge quality={quality} size={BADGE_SIZE} tip={qualityTip(quality)} />
      {note ? <Tip tip={note}>{named}</Tip> : named}
      <Link href={practice}>
        <Text role="body" tone="accent" style={styles.link}>
          Practice this line
        </Text>
      </Link>
    </View>
  );
}

interface RowProps {
  readonly move: ComparedMove;
  readonly badge?: ReactNode;
  /** What the badge says, for screen readers, which read the row's label in place of what's inside it. */
  readonly spoken?: string;
  readonly pointed: boolean;
  readonly onPoint: (uci?: Uci) => void;
}

function Row({ move, badge, spoken, pointed, onPoint }: RowProps) {
  const { theme } = useTheme();
  const { uci, san, change } = move;
  const point = () => onPoint(uci);
  const [hinted, hintText] = useSpokenHint('Shows this move on the board');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[san, spoken, change?.description].filter(Boolean).join(', ')}
      {...hinted}
      onPress={point}
      onFocus={point}
      onPointerMove={({ nativeEvent }) => {
        if (!pointed && hovers(nativeEvent.pointerType)) point();
      }}
      style={[
        styles.row,
        pointed && { backgroundColor: theme.semantic.color.tones.neutral.subtle },
      ]}
    >
      <View style={styles.move}>
        <Text role="body" style={styles.san}>
          <Notation>{san}</Notation>
        </Text>
        {badge}
      </View>
      {change ? (
        <Tip tip={change.description}>
          <Text role="caption" tone="secondary" style={styles.change}>
            {change.label}
          </Text>
        </Tip>
      ) : null}
      {hintText}
    </Pressable>
  );
}

/**
 * "Play on from here": the game's page over the review, where a new game
 * against the same opponent starts from the corrected line. Back returns to
 * the review, and Back again to the game reviewed.
 */
function PlayOn({ href }: { readonly href: Href }) {
  const { theme } = useTheme();
  const push = usePushUnlessNavigating();
  return (
    <Tip tip="A new game from the corrected position, against the same opponent. Back returns to the review.">
      <Link href={href} onPress={onPlainPress(() => push(href))}>
        <View style={styles.playOn}>
          <Icon name="play-outline" size={16} color={theme.semantic.color.tones.accent.text} />
          <Text role="body" tone="accent" style={styles.link}>
            Play on from here
          </Text>
        </View>
      </Link>
    </Tip>
  );
}

/** The label's badge beside the move, about the height of the notation's capitals. */
const BADGE_SIZE = 16;

const styles = StyleSheet.create({
  card: { overflow: 'hidden', paddingVertical: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    outlineOffset: -2,
  },
  move: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  san: { fontFamily: fonts.mono, fontSize: 17 },
  change: { minWidth: 44, textAlign: 'right', fontFamily: fonts.mono },
  hidden: { gap: 8 },
  guide: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  link: { textDecorationLine: 'underline' },
  playOn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
