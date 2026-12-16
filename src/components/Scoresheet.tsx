import { Inline, Pressable, Surface, Text, useTheme } from '@reactive/silk-native';
import { useEffect, useEffectEvent, useRef } from 'react';
import {
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  type ScrollViewInstance,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';

import type { ReviewQuality } from '@/analysis/quality';
import type { Ply } from '@/game/replay';
import { VERTICAL_PAN } from '@/theme/Narrow';
import { type Frame, revealOffset, type Viewport } from '@/theme/reveal';
import { fonts } from '@/theme/theme';

import { Eyebrow } from './Eyebrow';
import { Notation } from './Notation';
import { NotationSwitch } from './NotationSwitch';
import { QualityBadge } from './QualityBadge';
import { Icon } from '@/components/Icon';

interface Props {
  /** Every position of the game; `plies[n]` follows the nth move. */
  readonly plies: readonly Ply[];
  /**
   * Each move's mark: `marks[n]` for the move that leads to `plies[n + 1]`.
   * A label once the move is judged; in the review, until then, the label its
   * sketch gives it (`ReviewMove.sketch`), else why it has none: a move still
   * waiting for its analyses gets a dashed ring where its badge will go, and
   * one whose search gave up gets a warning mark.
   */
  readonly marks: readonly (Mark | undefined)[];
  readonly ply: number;
  /** The ply after a move that fell into a trap, marked as the mistake. */
  readonly trapped?: number;
  readonly onGoto: (ply: number) => void;
  /**
   * Instead of growing to at most 280px: `fill` fills the height it is
   * given; `shrink` takes its rows' height, down to the height it is given.
   * Either scrolls within it.
   */
  readonly height?: 'fill' | 'shrink';
}

/** Why a move has no label: its analyses haven't come in, or a search they need gave up. */
export type Unjudged = 'waiting' | 'failed';

/** What the scoresheet shows beside a move: its label, or why it has none. */
export type Mark = ReviewQuality | Unjudged;

/**
 * The moves as a two-column scoresheet (1. e4 e5), each with its mark, and
 * a move that fell into a trap marked; tap one to see it.
 */
export function Scoresheet({ height, ...sheet }: Props) {
  return (
    <Surface
      elevation="sunken"
      border="subtle"
      radius="md"
      style={[styles.sheet, height && styles[height]]}
    >
      {sheet.plies.length < 2 ? (
        <Text role="bodySm" tone="secondary" style={styles.empty}>
          The moves will appear here.
        </Text>
      ) : (
        <MoveRows {...sheet} height={height} />
      )}
    </Surface>
  );
}

/**
 * The moves' rows, scrolling, keeping the shown move's row in view
 * (`useRevealedRow`). Mounted only once there are moves, so a new game's
 * list starts unscrolled.
 */
function MoveRows({ plies, marks, ply, trapped, onGoto, height }: Props) {
  const { reveal, scrollProps, onRowLayout } = useRevealedRow(rowOf(ply));
  const san = (n: number) => plies[n]?.move?.san;
  const rows: number[] = [];
  for (let n = 1; n < plies.length; n += 2) rows.push(n);
  return (
    <ScrollView
      style={[height ? styles[height] : styles.scroll, VERTICAL_PAN]}
      contentContainerStyle={styles.content}
      // A new move, or text set larger, moves the rows.
      onContentSizeChange={reveal}
      {...scrollProps}
    >
      {rows.map((white, i) => (
        <Row
          key={white}
          white={white}
          whiteSan={san(white)}
          blackSan={san(white + 1)}
          whiteMark={marks[white - 1]}
          blackMark={marks[white]}
          selected={inRow(ply, white)}
          trapped={inRow(trapped, white)}
          striped={i % 2 === 1}
          onGoto={onGoto}
          onLayout={onRowLayout(i)}
        />
      ))}
    </ScrollView>
  );
}

/** The scoresheet's eyebrow, with the switch between piece icons and letters beside it. */
export function ScoresheetTitle() {
  return (
    <Inline align="center" gap="1" wrap="nowrap">
      <Eyebrow>Scoresheet</Eyebrow>
      <NotationSwitch />
    </Inline>
  );
}

interface RowProps {
  /** White's ply; Black's is the next one. */
  readonly white: number;
  readonly whiteSan?: string;
  readonly blackSan?: string;
  readonly whiteMark?: Mark;
  readonly blackMark?: Mark;
  /** The shown ply, when it's in this row. */
  readonly selected?: number;
  /** The trapped ply, when it's in this row. */
  readonly trapped?: number;
  readonly striped: boolean;
  readonly onGoto: (ply: number) => void;
  readonly onLayout: (event: LayoutChangeEvent) => void;
}

function Row({
  white,
  whiteSan,
  blackSan,
  whiteMark,
  blackMark,
  selected,
  trapped,
  striped,
  onGoto,
  onLayout,
}: RowProps) {
  const { theme } = useTheme();
  const cell = (n: number, san?: string, mark?: Mark) =>
    san === undefined ? (
      <View style={styles.rowCell} />
    ) : (
      <MoveCell
        san={san}
        mark={mark}
        current={n === selected}
        trapped={n === trapped}
        onPress={() => onGoto(n)}
        style={styles.rowCell}
      />
    );
  return (
    <View
      onLayout={onLayout}
      style={[
        styles.row,
        striped && { backgroundColor: theme.semantic.color.tones.neutral.subtle },
      ]}
    >
      <Text role="bodySm" tone="secondary" style={styles.number}>
        {(white + 1) / 2}
      </Text>
      {cell(white, whiteSan, whiteMark)}
      {cell(white + 1, blackSan, blackMark)}
    </View>
  );
}

/**
 * A move as the scoresheet writes it, to tap to see it: its notation and
 * its mark, filled when it's the move shown (`current`), outlined in danger
 * when it fell into a trap.
 */
export function MoveCell({
  san,
  mark,
  current,
  trapped,
  onPress,
  style,
}: {
  readonly san: string;
  readonly mark?: Mark;
  readonly current: boolean;
  readonly trapped?: boolean;
  readonly onPress: () => void;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const { accent, danger, neutral } = color.tones;
  // The move shown, a move that fell into a trap, or any other: ink, fill, and fill on hover.
  const [ink, fill, hoverFill] = current
    ? [accent.onSolid, accent.solid, accent.solid]
    : trapped
      ? [danger.text, danger.subtle, danger.subtleHover]
      : [color.textPrimary, undefined, neutral.subtle];
  const unjudged = isUnjudged(mark) ? mark : undefined;
  const quality = isUnjudged(mark) ? undefined : mark;
  // An unjudged move's mark: the move's ink when shown, quieter otherwise.
  const markInk = current ? ink : color.textSecondary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: current }}
      accessibilityLabel={
        trapped ? `${san}, fell into a trap` : unjudged && `${san}, ${UNJUDGED_SPOKEN[unjudged]}`
      }
      onPress={onPress}
      style={({ pressed, hovered }) => [
        styles.cell,
        { borderRadius: theme.semantic.radius.sm },
        trapped && { borderColor: danger.border },
        { backgroundColor: pressed || hovered ? hoverFill : fill },
        style,
      ]}
    >
      {trapped && <Icon name="warning" size={BADGE_SIZE - 2} color={ink} />}
      <Text role="body" style={[styles.san, { color: ink }]}>
        <Notation>{san}</Notation>
      </Text>
      {quality && <QualityBadge quality={quality} size={BADGE_SIZE} />}
      {unjudged === 'waiting' && <View style={[styles.ring, { borderColor: markInk }]} />}
      {unjudged === 'failed' && (
        <Icon name="alert-circle-outline" size={BADGE_SIZE} color={markInk} />
      )}
    </Pressable>
  );
}

/** A label's badge beside its move, about the height of the notation's capitals. */
const BADGE_SIZE = 15;

const isUnjudged = (mark?: Mark): mark is Unjudged => mark === 'waiting' || mark === 'failed';

/** What a screen reader hears after a move with no label yet. */
const UNJUDGED_SPOKEN: Readonly<Record<Unjudged, string>> = {
  waiting: 'not judged yet',
  failed: "Stockfish couldn't judge it",
};

/**
 * `ply` when it is in the row whose White move leads to `white` or after it;
 * only that row gets a value, so the rest keep their props and skip
 * re-rendering as the player steps.
 */
const inRow = (ply: number | undefined, white: number) =>
  ply === white || ply === white + 1 ? ply : undefined;

/** The index of the row holding `ply`: the first row at the start. */
const rowOf = (ply: number) => Math.max(0, Math.floor((ply - 1) / 2));

/**
 * Keeps the row at index `row` in view: whenever it changes, or the rows or
 * the viewport move (a new move, larger text, a resized sheet), the list
 * scrolls as little as shows it whole. A list the player scrolled stays put
 * while the shown row is in view.
 */
function useRevealedRow(row: number) {
  const scroll = useRef<ScrollViewInstance>(null);
  const viewport = useRef<Viewport>({ top: 0, height: 0 });
  const frames = useRef<Frame[]>([]);
  // The row's layout, the viewport's and the row changing come in any order:
  // each tries, and the last to come scrolls, once both are measured.
  const reveal = () => {
    const frame = frames.current[row];
    const y = frame && revealOffset(frame, viewport.current);
    if (y === undefined) return;
    // At once: an animated scroll's events report the offsets it passes, and
    // a reveal reckoning from one of those could leave its row off screen.
    scroll.current?.scrollTo({ y, animated: false });
    // A reveal in the same tick, before the scroll's event, reckons from here.
    viewport.current.top = y;
  };
  const revealNow = useEffectEvent(reveal);
  useEffect(() => revealNow(), [row]);
  return {
    reveal,
    onRowLayout: (index: number) => (event: LayoutChangeEvent) => {
      frames.current[index] = event.nativeEvent.layout;
      if (index === row) reveal();
    },
    scrollProps: {
      ref: scroll,
      scrollEventThrottle: 16,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        viewport.current.top = event.nativeEvent.contentOffset.y;
      },
      onLayout: (event: LayoutChangeEvent) => {
        viewport.current.height = event.nativeEvent.layout.height;
        reveal();
      },
    },
  };
}

const styles = StyleSheet.create({
  sheet: { overflow: 'hidden' },
  scroll: { maxHeight: 280 },
  fill: { flex: 1, minHeight: 0 },
  // React Native Web's scroll views grow unless told.
  shrink: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  // Room for the first and last cells' focus rings, which the scroll clips.
  content: { paddingVertical: 2 },
  empty: { padding: 16, textAlign: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  number: { width: 36, textAlign: 'right', paddingRight: 10, fontFamily: fonts.mono },
  rowCell: { flex: 1 },
  cell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    // Room for a trapped move's outline, so marking one doesn't shift the row.
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 9,
    paddingVertical: 4,
    // Overrides the theme's 2px focus-ring offset: 1px out, the 2px ring fits
    // in the 4px between cells.
    outlineOffset: 1,
  },
  san: { fontFamily: fonts.mono, fontSize: 15 },
  // Where the badge will go, a little inside its disc.
  ring: {
    width: BADGE_SIZE - 2,
    height: BADGE_SIZE - 2,
    margin: 1,
    borderRadius: BADGE_SIZE,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    opacity: 0.7,
  },
});
