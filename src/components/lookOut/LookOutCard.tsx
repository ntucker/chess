import { Button, Surface, Text, useTheme } from '@reactive/silk-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { moveArrow } from '@/board/drawing';
import { Icon } from '@/components/Icon';
import { MiniBoard } from '@/components/MiniBoard';
import { usePushUnlessNavigating } from '@/components/navigation';
import { Notation } from '@/components/Notation';
import { Tip } from '@/components/Tip';
import { type Color, lastStep, lineText, numberedMove, sanAt } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import type { LessonId } from '@/resources/lesson';
import { reviewHref } from '@/review/address';
import { useFontScale } from '@/theme/Narrow';
import { fonts } from '@/theme/theme';
import { touchTarget } from '@/theme/touch';

/**
 * A move to look out for: the board it is played on, the moves that lead
 * there, the move in red with what is said of it, and a way to find a better
 * one: its review, as of a game played in Practice, which judges each try.
 */
export function LookOutCard({
  line,
  side,
  mistake,
  instead,
  lesson,
  beside,
  children,
}: {
  readonly line: readonly Uci[];
  /** The learner's side, to move. */
  readonly side: Color;
  readonly mistake: Uci;
  /** The move to play there, drawn beside it. */
  readonly instead?: Uci;
  /** The lesson whose moves count as right in the review. */
  readonly lesson?: LessonId;
  /** Said beside the move: how often it is played. */
  readonly beside: ReactNode;
  readonly children: ReactNode;
}) {
  const { color } = useTheme().theme.semantic;
  const push = usePushUnlessNavigating();
  const fontScale = useFontScale();
  const { key, move: last } = lastStep(line);
  const played = numberedMove(sanAt(key, mistake), line.length + 1);
  const moves = [...line, mistake];
  const practice = () =>
    push(reviewHref(moves, side, lesson, { ply: moves.length, mode: 'practice' }));
  const arrows = [moveArrow(mistake, 'danger')];
  if (instead) arrows.push(moveArrow(instead, 'main'));
  return (
    <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
      <View role="img" aria-label={`The board before ${played}`}>
        <MiniBoard
          position={key}
          orientation={side}
          lit={last ? [last.from, last.to] : []}
          highlight="lastMove"
          arrows={arrows}
          squareSize={SQUARE}
        />
      </View>
      <View style={[styles.words, { flexBasis: WORDS * fontScale }]}>
        {line.length ? (
          <Text role="caption" tone="secondary" style={styles.line}>
            <Notation>{lineText(line, 0)}</Notation>
          </Text>
        ) : null}
        <View style={styles.played}>
          <Text role="heading" style={{ color: color.tones.danger.text }}>
            <Notation>{played}</Notation>
          </Text>
          {beside}
        </View>
        {children}
        <Tip tip={`Opens the board here to find a better move than ${played}.`}>
          <Button
            size="sm"
            variant="outline"
            accessibilityLabel={`Practice a better move than ${played}`}
            onPress={practice}
            style={styles.practice}
          >
            <Icon name="play-outline" size={15} /> Practice it
          </Button>
        </Tip>
      </View>
    </Surface>
  );
}

/** A square of a card's board: large enough to read the pieces, small enough for the words beside it on a phone. */
const SQUARE = 18;
/** The least width the words need beside it, at the system's normal text size. */
const WORDS = 110;

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    // The words go below the board where large text leaves them too little room beside it.
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 16,
    padding: 12,
  },
  words: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 4, alignItems: 'flex-start' },
  line: { fontFamily: fonts.mono },
  played: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  practice: { minHeight: touchTarget, marginTop: 4, borderRadius: 999 },
});
