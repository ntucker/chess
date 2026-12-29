import { Pressable, Text, useTheme } from '@reactive/silk-native';
import { StyleSheet } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { Tip } from '@/components/Tip';
import { touchTarget } from '@/theme/touch';

/** One of the things to do in a `PersonMenu`, a row; without `onPress` it can't be done now, and `tip` says why. */
export function MenuAction({
  icon,
  children,
  label = children,
  tip,
  onPress,
}: {
  readonly icon: IconName;
  readonly children: string;
  /** What screen readers call it, where `children` leave out whom it is for. */
  readonly label?: string;
  readonly tip: string;
  readonly onPress: (() => void) | undefined;
}) {
  const { color } = useTheme().theme.semantic;
  return (
    <Tip tip={tip} focusable={!onPress}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={!onPress}
        onPress={onPress}
        style={({ hovered, pressed }) => [
          styles.row,
          !onPress && styles.disabled,
          onPress && (hovered || pressed) && { backgroundColor: color.tones.neutral.subtle },
        ]}
      >
        <Icon name={icon} size={18} color={color.textSecondary} />
        <Text role="bodySm" numberOfLines={1} style={styles.text}>
          {children}
        </Text>
      </Pressable>
    </Tip>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget,
    paddingVertical: 9,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 8,
  },
  text: { flexShrink: 1 },
  /** As silk's controls show they do nothing now. */
  disabled: { opacity: 0.4 },
});
