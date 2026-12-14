import { Inline, Pressable, Stack, Surface, Text, useTheme } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { IconActions } from '@/components/IconActions';
import { Notation } from '@/components/Notation';
import { QualityBadge } from '@/components/QualityBadge';
import { numberedMove } from '@/game/replay';
import { fonts } from '@/theme/theme';

import type { ReviewView } from './reviewView';

/**
 * The learner's side line, as a strip of its moves: tap one to show it on
 * the board. On the line, the board's move is marked, and Back to the game
 * returns to the game's position it left, where the arrows follow the game
 * again. At that position, the strip lets the learner go back onto it.
 */
export function SideLine({
  side,
  toSide,
}: Pick<ReviewView, 'toSide'> & {
  readonly side: NonNullable<ReviewView['side']>;
}) {
  const labelled = useLabelled();
  const { theme } = useTheme();
  const { color, radius } = theme.semantic;
  const { accent, neutral } = color.tones;
  return (
    <Stack style={labelled}>
      <Inline align="center" justify="between" wrap="nowrap">
        <Eyebrow>Your line</Eyebrow>
        {side.at ? (
          <IconActions
            actions={[
              {
                icon: 'arrow-undo',
                tip: 'Back to the game: the arrows follow its moves again',
                onPress: () => toSide(0),
              },
            ]}
          />
        ) : null}
      </Inline>
      <Surface elevation="sunken" border="subtle" radius="md" style={styles.strip}>
        {side.moves.map((move, n) => {
          const ply = side.from + n + 1;
          const current = side.at === n + 1;
          // White's moves, and the line's first, carry their number: "12…Nf3 Nc6 13.Bb5".
          const named = ply % 2 === 1 || n === 0 ? numberedMove(move.san, ply, '…') : move.san;
          const ink = current ? accent.onSolid : color.textPrimary;
          return (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityState={{ selected: current }}
              onPress={() => toSide(n + 1)}
              style={({ pressed, hovered }) => [
                styles.move,
                { borderRadius: radius.sm },
                {
                  backgroundColor: current
                    ? accent.solid
                    : pressed || hovered
                      ? neutral.subtle
                      : undefined,
                },
              ]}
            >
              <Text role="body" style={[styles.san, { color: ink }]}>
                <Notation>{named}</Notation>
              </Text>
              {move.quality ? <QualityBadge quality={move.quality} size={BADGE_SIZE} /> : null}
            </Pressable>
          );
        })}
        <View style={styles.end} />
      </Surface>
    </Stack>
  );
}

/** As the scoresheet's badges. */
const BADGE_SIZE = 14;

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 4 },
  move: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  san: { fontFamily: fonts.mono, fontSize: 15 },
  end: { flexGrow: 1 },
});
