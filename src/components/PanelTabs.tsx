import { a11yState, Pressable, Text, useMotion, useTheme } from '@reactive/silk-native';
import { useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/Icon';

interface Tab<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon: IconName;
}

interface Props<T extends string> {
  /** Names the tabs for screen readers. */
  readonly label: string;
  readonly tabs: readonly Tab<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly style?: StyleProp<ViewStyle>;
}

/**
 * Tabs over a panel: each an icon and its label on a hairline, the chosen
 * one lit, with a bar under it that slides to the next one chosen.
 */
export function PanelTabs<T extends string>({ label, tabs, value, onChange, style }: Props<T>) {
  const { color } = useTheme().theme.semantic;
  const slide = useMotion('snappy');
  // Each tab's left edge and width, measured: the bar follows the chosen one's.
  const [frames, setFrames] = useState<Partial<Record<T, Frame>>>({});
  const chosen = frames[value];
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={[styles.tabs, { borderBottomColor: color.borderSubtle }, style]}
    >
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <Pressable
            key={tab.value}
            accessibilityRole="tab"
            {...a11yState({ selected })}
            onPress={() => onChange(tab.value)}
            onLayout={({ nativeEvent: { layout } }) =>
              setFrames((all) => {
                const { x, width } = layout;
                const was = all[tab.value];
                return was?.x === x && was.width === width
                  ? all
                  : { ...all, [tab.value]: { x, width } };
              })
            }
            style={({ hovered, pressed }) => [
              styles.tab,
              !selected && (hovered || pressed) && { backgroundColor: color.tones.neutral.subtle },
            ]}
          >
            {({ hovered }) => {
              const lit = selected || hovered;
              return (
                <>
                  <Icon
                    name={tab.icon}
                    size={ICON_SIZE}
                    color={selected ? color.tones.accent.text : color.textSecondary}
                  />
                  <Text role="label" tone={lit ? 'primary' : 'secondary'}>
                    {tab.label}
                  </Text>
                </>
              );
            }}
          </Pressable>
        );
      })}
      {chosen ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.bar,
            {
              left: chosen.x,
              width: chosen.width,
              backgroundColor: color.tones.accent.solid,
              // A Reanimated CSS transition, which StyleSheet's types don't know.
              transitionProperty: ['left', 'width'],
              transitionDuration: slide.durationMs,
              transitionTimingFunction: slide.easing,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

/** Where a tab sits along the row. */
interface Frame {
  readonly x: number;
  readonly width: number;
}

const ICON_SIZE = 18;
/** The lit bar's thickness, over the row's hairline. */
const BAR = 2;

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10 + BAR,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  bar: { position: 'absolute', bottom: -BAR / 2, height: BAR, borderRadius: BAR },
});
