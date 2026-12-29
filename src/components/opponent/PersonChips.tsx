import { a11yState, Pressable, Spinner, Text, useTheme } from '@reactive/silk-native';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { useSpokenHint } from '@/components/SpokenHint';
import { SiteMark } from '@/components/sites/SiteMark';
import { Tip } from '@/components/Tip';
import type { GameSite } from '@/game/origin';
import type { Speed } from '@/import/game';
import { gameNoun } from '@/profile/person';
import { useFontScale } from '@/theme/Narrow';
import { lineHeightOf } from '@/theme/theme';
import { TOUCH_TARGET, touchOverlap, touchPadding, touchTarget } from '@/theme/touch';

/** The people one is chosen from, each a `PersonChip`, in rows. */
export function PersonChips({
  label,
  ref,
  children,
}: {
  /** What the choice is of, for screen readers: "Who you play". */
  readonly label: string;
  readonly ref?: Ref<ComponentRef<typeof View>>;
  readonly children: ReactNode;
}) {
  return (
    <View ref={ref} accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.people}>
      {children}
    </View>
  );
}

/** One of the people to choose from, as a pill, outlined in the accent while chosen. */
export function PersonChip({
  ref,
  chosen,
  onPress,
  sites = [],
  only,
  menu,
  children,
}: {
  readonly ref?: Ref<ComponentRef<typeof View>>;
  readonly chosen: boolean;
  readonly onPress: () => void;
  /** Where they play, each site's mark before the name; none where the name says enough. */
  readonly sites?: readonly GameSite[];
  /** The pace whose games alone count, if one does: "Ned blitz". */
  readonly only?: Speed;
  /** For one whose press opens a menu, once chosen. */
  readonly menu?: ChipMenu;
  readonly children: string;
}) {
  const [hinted, hintText] = useSpokenHint(menu?.hint);
  const { color } = useTheme().theme.semantic;
  const { accent, neutral } = color.tones;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="radio"
      accessibilityLabel={[
        children,
        ...sites,
        ...(only ? [`${gameNoun({ speed: only })}s only`] : []),
        ...(menu?.isLoading ? ['loading games'] : []),
      ].join(', ')}
      {...a11yState({ checked: chosen })}
      {...hinted}
      onPress={onPress}
      style={({ hovered, pressed }) => [
        styles.chip,
        {
          borderColor: chosen ? accent.solid : neutral.border,
          backgroundColor: chosen
            ? accent.subtle
            : hovered || pressed
              ? neutral.subtle
              : 'transparent',
        },
      ]}
    >
      {sites.map((site) => (
        <SiteMark key={site} site={site} />
      ))}
      <Text
        role="label"
        tone={chosen ? 'primary' : 'secondary'}
        numberOfLines={1}
        style={styles.name}
      >
        {children}
      </Text>
      {only ? (
        <Text role="label" style={{ color: accent.text }}>
          {only}
        </Text>
      ) : null}
      {menu ? (
        <>
          {menu.isLoading ? <Spinner size="sm" tone="accent" aria-hidden /> : null}
          <Icon name={menu.open ? 'chevron-up' : 'chevron-down'} size={12} color={accent.text} />
          {hintText}
        </>
      ) : null}
    </Pressable>
  );
}

/** The menu a chosen `PersonChip` opens. */
interface ChipMenu {
  readonly open: boolean;
  /** What it is for, for screen readers. */
  readonly hint: string;
  /** Games of theirs are on their way. */
  readonly isLoading: boolean;
}

/** After the chips: opens a search for someone to add to them, and closes it while it shows (`open`). */
export function AddPersonChip({
  open,
  label,
  named,
  tip,
  onPress,
}: {
  readonly open: boolean;
  readonly label: string;
  /** Its label shows, for a learner who has added nobody yet. */
  readonly named: boolean;
  readonly tip: string;
  readonly onPress: () => void;
}) {
  const { color } = useTheme().theme.semantic;
  const { neutral } = color.tones;
  return (
    <Tip tip={tip}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={[styles.addTarget, !named && styles.roundTarget]}
      >
        {({ hovered, pressed }) => (
          <View
            style={[
              styles.chip,
              styles.add,
              !named && styles.round,
              { borderColor: neutral.border },
              (hovered || pressed) && { backgroundColor: neutral.subtle },
            ]}
          >
            <Icon name={open ? 'close' : 'add'} size={18} color={color.textSecondary} />
            {named ? (
              <Text role="label" tone="secondary">
                {label}
              </Text>
            ) : null}
          </View>
        )}
      </Pressable>
    </Tip>
  );
}

const HEIGHT = 34;
const BORDER = 1.5;

/** A chip's height at the learner's text size. */
export const useChipHeight = () =>
  Math.max(HEIGHT, lineHeightOf('label') * useFontScale() + 2 * BORDER);

/** The space between two chips, and between two rows of them. */
export const CHIP_GAP = 8;
/** How far above the add button a press still reaches it. */
const REACH_ABOVE = CHIP_GAP / 2;
/** What `touchPadding`, which pads both sides alike, takes to add all that is left to a finger's height below. */
const REST = 2 * (REACH_ABOVE + HEIGHT) - TOUCH_TARGET;

const styles = StyleSheet.create({
  people: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: CHIP_GAP },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    minHeight: HEIGHT,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: BORDER,
  },
  name: { flexShrink: 1 },
  // A finger's height, more of it below: above, it would meet that of the switch over it in the settings.
  addTarget: {
    paddingTop: REACH_ABOVE,
    marginTop: -REACH_ABOVE,
    paddingBottom: touchPadding(REST),
    marginBottom: touchOverlap(REST),
    alignItems: 'center',
  },
  // A finger's width: what that adds on each side stays within the gap there.
  roundTarget: { minWidth: touchTarget, marginHorizontal: touchOverlap(HEIGHT) },
  add: { borderStyle: 'dashed' },
  round: { width: HEIGHT, paddingHorizontal: 0, justifyContent: 'center' },
});
