import { Text } from '@reactive/silk-native';
import { type StyleProp, StyleSheet, Text as InlineText, type TextStyle } from 'react-native';

import { Notation } from '@/components/Notation';
import { splitMoves } from '@/game/notation';
import { narrowLength, narrowStyles } from '@/theme/narrow';
import { useNarrowStyles } from '@/theme/Narrow';
import { themes } from '@/theme/theme';

/** Space between an eyebrow and what it labels: Silk's step 3, less on a narrow page. */
const LABEL_GAP = narrowLength('label-gap', themes.dark.semantic.space[3]);
/** Space between the panel's sections, each under its eyebrow: Silk's step 5, less on a narrow page. */
const SECTION_GAP = narrowLength('section-gap', themes.dark.semantic.space[5]);

interface Props {
  readonly children: string;
  /** Its ink: the secondary unless it says. */
  readonly tone?: 'primary' | 'secondary';
  readonly numberOfLines?: number;
  /** Changes to its size or spacing, as in the narrow header. */
  readonly style?: StyleProp<TextStyle>;
}

/**
 * The small spaced capitals that label a section of the panel. A move it
 * names keeps its case, which is part of it: "AFTER 5.d3", never "5.D3".
 */
export function Eyebrow({ children, tone = 'secondary', numberOfLines, style }: Props) {
  return (
    <Text role="caption" tone={tone} numberOfLines={numberOfLines} style={[styles.eyebrow, style]}>
      {splitMoves(children).map((part, n) =>
        n % 2 ? (
          <InlineText key={n} style={styles.move}>
            <Notation>{part}</Notation>
          </InlineText>
        ) : (
          part
        ),
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  eyebrow: { textTransform: 'uppercase', letterSpacing: 1.6 },
  move: { textTransform: 'none' },
});

const STYLES = narrowStyles((px) => ({
  labelled: { gap: px(LABEL_GAP) },
  sections: { gap: px(SECTION_GAP) },
}));

/** A Stack's style that spaces an eyebrow from what it labels. */
export const useLabelled = () => useNarrowStyles(STYLES).labelled;

/** A Stack's style that spaces the panel's sections. */
export const useSections = () => useNarrowStyles(STYLES).sections;
