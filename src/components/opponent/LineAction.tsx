import { StyleSheet } from 'react-native';

import { HeaderButton } from '@/components/HeaderButton';
import type { IconName } from '@/components/Icon';
import { Tip } from '@/components/Tip';
import { touchTarget } from '@/theme/touch';

/** What can be done with what a line of "Who you play" tells, at the line's end: a bare icon, explained by its `tip`. */
export function LineAction({
  icon,
  label,
  tip,
  disabled = false,
  onPress,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly tip: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Tip tip={tip} focusable={disabled}>
      <HeaderButton
        icon={icon}
        iconSize={18}
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        style={styles.button}
        onPress={onPress}
      />
    </Tip>
  );
}

const styles = StyleSheet.create({
  button: { minWidth: touchTarget, minHeight: touchTarget },
});
