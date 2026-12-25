import { Pressable, Stack, Surface, Text, useTheme } from '@reactive/silk-native';
import { type Href, Link } from 'expo-router';
import { Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ReviewQuality } from '@/analysis/quality';
import { hovers } from '@/board/pointer';
import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { PointingArea } from '@/components/lesson/PointingArea';
import { onPlainPress, usePushUnlessNavigating } from '@/components/navigation';
import { Notation } from '@/components/Notation';
import { lossDetail, qualityTip, TippedBadge } from '@/components/QualityBadge';
import { useSpokenHint } from '@/components/SpokenHint';
import { InfoMark, Tip } from '@/components/Tip';
import { CandidateList } from '@/components/lesson/CandidateList';
import type { GuideList } from '@/lesson/guideList';
import type { Uci } from '@/lesson/lesson';
import type { LiveShares } from '@/lesson/select';
import type { ComparedMove, Comparison } from '@/review/comparison';
import { lostBy } from '@/review/review';
import { type Answer, ANSWER_OWNERS, type GuideAnswer, type Try } from '@/review/retry';
import { fonts } from '@/theme/theme';
import { Icon, type IconName } from '@/components/Icon';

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
   * passes or Show best, or until the move is judged; on a side line's
   * first move in place of a moment's, until a retry of the game's move passes.
   */
  readonly hidden?: 'until retry' | 'until found' | 'until judged';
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
  /** Plays a row's move of Stockfish's or the guide's in place of the move played. */
  readonly onPlay: (uci: Uci) => void;
}

/** A move against the lesson's guide (`gameTheory`). */
export interface MoveTheory {
  /** Whether it left the guide: the guide has moves where it was played, and it isn't one. */
  readonly left: boolean;
  /** The guide's list in the position it was played in (`guideList`); none where it lists no move. */
  readonly list?: GuideList;
  /** The shares asked for where `list`'s rows lack them (`rowShare`). */
  readonly live?: LiveShares;
  /** Whether `list` shows its rare rows (`Guidance.rare`). */
  readonly rareShown: boolean;
  /** Shows or hides `list`'s rare rows. */
  readonly onShowRare: (shown: boolean) => void;
  /** Past the guide: where the game stopped following it (`departureWords`), and going there. */
  readonly departure?: { readonly text: string; readonly onGo?: () => void };
}

/**
 * The move shown, as cards: the move played, with its label; the learner's
 * tries at it; the guide's moves in the same position, or where the game
 * stopped following it; and Stockfish's other top moves from the same
 * position, or "Other moves hidden" until a retry passes (which hides the
 * guide's moves too). Each says how it changes the
 * position for the learner. Pointing at a row (the mouse moving over it,
 * keyboard focus, or a tap, a hold for Stockfish's and the guide's)
 * previews its move on the board; the mouse or focus leaving the cards ends
 * the preview (`PointingArea`). Pressing one of Stockfish's or the guide's
 * plays it in place of the move played (`onPlay`), as the lesson's list does.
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
  onPlay,
}: Props) {
  const labelled = useLabelled();
  const { played, others } = comparison;
  const tip = quality && qualityTip(quality, qualityDetail);
  const guideMove = guide?.guide;
  return (
    <PointingArea onLeave={() => onPoint(undefined)}>
      <Stack gap="4">
        <Stack style={labelled}>
          <Eyebrow>{whose === 'yours' ? 'Your move' : 'Their move'}</Eyebrow>
          <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
            <Row
              move={played}
              {...marked([
                quality && tip && badgeMark(quality, tip),
                theory?.left && iconMark(LEFT_ICON, 'Left the guide here.'),
              ])}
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
        {theory?.list && !hidden ? (
          <GuideCard
            list={theory.list}
            live={theory.live}
            rareShown={theory.rareShown}
            onShowRare={theory.onShowRare}
            pointed={pointed}
            onPoint={onPoint}
            onPlay={onPlay}
          />
        ) : null}
        {!hidden && others.length ? (
          <Stack style={labelled}>
            <Eyebrow>{"Stockfish's moves"}</Eyebrow>
            <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
              {others.map((move) => (
                <Row
                  key={move.uci}
                  move={move}
                  {...marked([
                    move.label.quality &&
                      badgeMark(
                        move.label.quality,
                        qualityTip(move.label.quality, lossDetail(lostBy(move.label))),
                      ),
                  ])}
                  pointed={pointed === move.uci}
                  onPoint={onPoint}
                  onPlay={onPlay}
                />
              ))}
            </Surface>
          </Stack>
        ) : null}
        {/* Past the guide, after the moves: the same on every move there. */}
        {theory?.departure && !hidden ? <DepartureCard {...theory.departure} /> : null}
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
  const tip = qualityTip(tried.quality, lossDetail(tried.loss));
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

/** What the hidden row's tooltip says shows Stockfish's moves. */
const HIDDEN_TIPS: Readonly<Record<NonNullable<Props['hidden']>, string>> = {
  'until retry': "Retry, or press Show best, to see Stockfish's moves",
  'until found':
    "Stockfish's moves show once you retry the game's move here and find a good move that beats it, or press Show best there",
  'until judged': "Stockfish's moves show once this move is judged",
};

/** Stands in for Stockfish's moves until a try at the moment passes or Show best is pressed, or the move is judged. */
function HiddenRow({ until }: { readonly until: NonNullable<Props['hidden']> }) {
  const { theme } = useTheme();
  const muted = theme.semantic.color.textSecondary;
  return (
    <Tip tip={HIDDEN_TIPS[until]}>
      <View style={[styles.row, styles.hidden]}>
        <Icon name="eye-off-outline" size={16} color={muted} />
        <Text role="caption" tone="secondary">
          Other moves hidden
        </Text>
      </View>
    </Tip>
  );
}

/** The mark of leaving the guide: a turn off the line. */
const LEFT_ICON = 'return-down-forward';

/** A mark beside a row's move, and its tip. */
interface Mark {
  readonly tip: string;
  readonly node: ReactNode;
}

/** A label's badge as a mark. */
const badgeMark = (quality: ReviewQuality, tip: string): Mark => ({
  tip,
  node: <TippedBadge quality={quality} size={BADGE_SIZE} tip={tip} />,
});

/** An icon as a mark, muted like an info mark. */
const iconMark = (name: IconName, tip: string): Mark => ({
  tip,
  node: (
    <Tip tip={tip}>
      <InfoMark name={name} size={BADGE_SIZE} />
    </Tip>
  ),
});

/** A row's marks, those given, as its badge and what screen readers hear of them. */
function marked(marks: readonly (Mark | false | undefined | '')[]) {
  const shown = marks.filter((mark): mark is Mark => !!mark);
  return {
    badge: shown.map(({ tip, node }) => <Fragment key={tip}>{node}</Fragment>),
    spoken: shown.map(({ tip }) => tip).join(' '),
  };
}

/** The guide's list where the move was played, as the lesson lists it there, the move played marked. */
function GuideCard({
  list,
  live,
  rareShown,
  onShowRare,
  pointed,
  onPoint,
  onPlay,
}: Pick<MoveTheory, 'live' | 'rareShown' | 'onShowRare'> &
  Pick<Props, 'onPoint' | 'onPlay'> & {
    readonly list: GuideList;
    readonly pointed?: Uci;
  }) {
  return (
    <CandidateList
      {...list}
      live={live}
      pointed={pointed}
      rareShown={rareShown}
      onShowRare={onShowRare}
      playable
      onPlay={({ move }) => onPlay(move.uci)}
      onPoint={onPoint}
      onTabOut={() => onPoint(undefined)}
      density="comfortable"
    />
  );
}

/** Past the guide: a card naming where the game left it, which goes there. */
function DepartureCard(departure: NonNullable<MoveTheory['departure']>) {
  const labelled = useLabelled();
  return (
    <Stack style={labelled}>
      <Eyebrow>The guide</Eyebrow>
      <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
        <DepartureRow {...departure} />
      </Surface>
    </Stack>
  );
}

/** Past the guide: where the game stopped following it, as a row that goes there. */
export function DepartureRow({ text, onGo }: NonNullable<MoveTheory['departure']>) {
  const [hinted, hintText] = useSpokenHint(onGo && 'Goes to that move');
  const words = (
    <View style={[styles.row, styles.hidden]}>
      <InfoMark name={LEFT_ICON} size={16} />
      <Text role="body" tone="secondary" style={onGo && styles.link}>
        <Notation>{text}</Notation>
      </Text>
    </View>
  );
  if (!onGo) return words;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={text} {...hinted} onPress={onGo}>
      {words}
      {hintText}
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
  /** Plays the row's move: a press does, and a hold previews it, as the lesson's playable rows do. Without, a press previews it. */
  readonly onPlay?: (uci: Uci) => void;
}

function Row({ move, badge, spoken, pointed, onPoint, onPlay }: RowProps) {
  const { theme } = useTheme();
  const { uci, san, change } = move;
  const point = () => onPoint(uci);
  const [hinted, hintText] = useSpokenHint(
    onPlay ? 'Plays this move' : 'Shows this move on the board',
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[san, spoken, change?.description].filter(Boolean).join(', ')}
      {...hinted}
      onPress={onPlay ? () => onPlay(uci) : point}
      onLongPress={point}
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
