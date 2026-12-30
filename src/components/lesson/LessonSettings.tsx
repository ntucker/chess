import { Inline, Stack } from '@reactive/silk-native';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { FootnoteLink } from '@/components/FootnoteLink';
import { LichessAccount } from '@/components/LichessAccount';
import { ProfileChoice } from '@/components/opponent/ProfileChoice';
import { Sheet } from '@/components/Sheet';
import { SourceFootnote } from '@/components/SourceLink';
import { OpponentStrength } from '@/components/StrengthSlider';
import { ThemeChoice } from '@/components/ThemeSwitch';
import { NarrowOnly } from '@/theme/Narrow';
import type { Color } from '@/game/replay';
import type { LessonSource } from '@/lesson/lesson';
import { lineHeightOf } from '@/theme/theme';
import { touchOverlap } from '@/theme/touch';

import { LessonControls } from './LessonControls';
import { SideChoice } from './SideChoice';
import { SourceCredits } from './SourceCredits';

interface Props extends ComponentProps<typeof LessonControls> {
  /** Whether the sheet shows (`Sheet`). */
  readonly open: boolean;
  readonly onClose: () => void;
  /** The side the learner plays, and what plays the other from its start (`SideChoice`). */
  readonly learner: Color;
  readonly onPlayAs: (side: Color) => void;
  /** The lesson's sources, credited at the sheet's foot. */
  readonly sources: readonly LessonSource[];
}

/**
 * The lesson's settings, in a sheet: on a phone the lichess account and the
 * theme beside its title, then the side the learner plays, the lesson's switches,
 * who the opponent plays as and its strength, the sources, and links to the source code and the
 * licenses. A phone's header opens it; a wide page's gear beside the mode,
 * which the player's bar holds there (`modeInBar`).
 */
export function LessonSettings({ open, onClose, learner, onPlayAs, sources, ...controls }: Props) {
  return (
    <Sheet
      open={open}
      title="Settings"
      // A wide page's header shows them already (Header's `holdsHeaderChoices`).
      aside={
        <NarrowOnly>
          <Inline gap="2" align="center" wrap="nowrap">
            <LichessAccount />
            <ThemeChoice />
          </Inline>
        </NarrowOnly>
      }
      onClose={onClose}
    >
      {/* Wider than a phone's panel sections (`useSections`): a finger's room reaches into the gaps (`touchOverlap`). */}
      <Stack gap="5">
        {/* A phone's name-bar discs are dots too small to find; this swaps sides from the sheet, in a lesson too. */}
        <SideChoice side={learner} onChange={onPlayAs} />
        <LessonControls {...controls} />
        <ProfileChoice />
        <OpponentStrength byEdge />
        <SourceCredits sources={sources} />
        {/* At each end of one line; where large text wraps them, the gap keeps the links' taps apart. */}
        <Inline gap="4" align="center" justify="between">
          <SourceFootnote />
          <View style={styles.link}>
            <FootnoteLink href="/licenses">Licenses</FootnoteLink>
          </View>
        </Inline>
      </Stack>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  // Spaced by its text, as the footnote beside it is.
  link: { marginVertical: touchOverlap(lineHeightOf('caption')) },
});
