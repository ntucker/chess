import { Inline, Stack, Surface } from '@reactive/silk-native';
import { StyleSheet } from 'react-native';

import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { IconActions } from '@/components/IconActions';
import { MoveCell } from '@/components/Scoresheet';
import { numberedSans } from '@/game/replay';

import { reviewMark, type ReviewView } from './reviewView';

/**
 * The learner's side line, as a strip of its moves marked as the scoresheet
 * marks the game's: tap one to show it on the board. On the line, the
 * board's move is filled, and Back to the game returns to the game's
 * position it left, where the arrows follow the game again. At that
 * position, the strip lets the learner go back onto it.
 */
export function SideLine({
  side,
  toSide,
  goto,
}: Pick<ReviewView, 'toSide' | 'goto'> & {
  readonly side: NonNullable<ReviewView['side']>;
}) {
  const labelled = useLabelled();
  const sans = numberedSans(
    side.moves.map(({ san }) => san),
    side.from + 1,
    '…',
  );
  return (
    <Stack style={labelled}>
      <Inline align="center" justify="between" wrap="nowrap">
        <Eyebrow>Your line</Eyebrow>
        {side.at ? (
          <IconActions
            actions={[
              {
                icon: 'arrow-undo',
                tip: 'Return to the game: the arrows follow its moves again',
                onPress: () => goto(side.from),
              },
            ]}
          />
        ) : null}
      </Inline>
      <Surface elevation="sunken" border="subtle" radius="md" style={styles.strip}>
        {side.moves.map((move, n) => (
          <MoveCell
            key={n}
            san={sans[n]}
            mark={reviewMark(move)}
            current={side.at === n + 1}
            onPress={() => toSide(n + 1)}
          />
        ))}
      </Surface>
    </Stack>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 4 },
});
