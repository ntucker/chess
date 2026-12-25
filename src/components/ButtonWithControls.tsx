import { Pressable, type PressableProps, type PressableState } from '@reactive/silk-native';
import { type ComponentRef, type ReactNode, type Ref, useRef } from 'react';
import { type StyleProp, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';

const WEB = process.env.EXPO_OS === 'web';

interface Props extends Omit<
  PressableProps,
  'children' | 'accessibilityRole' | 'role' | 'style' | 'ref'
> {
  readonly ref?: Ref<ComponentRef<typeof View>>;
  readonly style: (state: Pick<PressableState, 'hovered' | 'pressed'>) => StyleProp<ViewStyle>;
  /** The id of what describes the button on the web (`useSpokenHint`). */
  readonly 'aria-describedby'?: string;
  readonly children: ReactNode;
}

/**
 * A button whose contents hold another control, like a row with a chip of
 * its own: a press on that control is the control's alone, and one anywhere
 * else is the row's. Natively it is one Pressable, which a screen reader
 * reads with its contents as one control, so give what the inner control
 * does as an accessibility action too. HTML allows no button inside a
 * button, so on the web the row's button is empty and lies under the
 * contents, beside them: it takes the keyboard and screen readers, while the
 * row around both takes the pointer.
 */
export function ButtonWithControls({ ref, style, children, ...props }: Props) {
  const button = useRef<ComponentRef<typeof View>>(null);
  if (!WEB) {
    return (
      <Pressable ref={ref} accessibilityRole="button" style={style} {...props}>
        {children}
      </Pressable>
    );
  }
  const { accessibilityLabel, 'aria-describedby': describedBy, onFocus, ...pointed } = props;
  // A mouse going down on the row focuses it, and it hands the focus on, so the keyboard goes on
  // from the button. The browser then shows the ring only from the next key, as for any button
  // clicked, which it doesn't for a focus a press handler moves.
  const handFocusOn: ViewProps['onFocus'] = (event) => {
    if (event.target === event.currentTarget)
      (button.current as unknown as HTMLElement).focus({ preventScroll: true });
  };
  return (
    // It takes the presses around the row, not as the row: React Native Web ends a press where
    // what loses focus is, or holds, what is pressed.
    <Pressable {...pointed} {...NOT_FOCUSABLE} style={styles.noBox}>
      {(state) => (
        <View ref={ref} tabIndex={-1} onFocus={handFocusOn} style={[style(state), styles.row]}>
          <Pressable
            ref={button}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            {...{ 'aria-describedby': describedBy }}
            onFocus={onFocus}
            onPress={pointed.onPress}
            style={UNDER_CONTENTS}
          />
          {children}
        </View>
      )}
    </Pressable>
  );
}

/** React Native Web makes a Pressable focusable unless its `tabIndex` is null, which the types don't allow. */
const NOT_FOCUSABLE = { tabIndex: null } as unknown as Pick<PressableProps, 'tabIndex'>;

const styles = StyleSheet.create({
  noBox: { display: 'contents' },
  // As in a button: no text to select, and no wait for a second tap that zooms.
  row: { userSelect: 'none', touchAction: 'manipulation' } as ViewStyle,
});

const UNDER_CONTENTS = {
  ...StyleSheet.absoluteFill,
  // A Pressable under the mouse ends the hover of the one around it, so the pointer passes to the row.
  pointerEvents: 'none',
  // The focus ring follows the row's edge.
  borderRadius: 'inherit',
  outlineOffset: 'inherit',
} as unknown as ViewStyle;
