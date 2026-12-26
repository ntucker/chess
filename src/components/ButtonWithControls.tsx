import { Pressable, type PressableProps, type PressableState } from '@reactive/silk-native';
import { type ComponentRef, type ReactNode, type Ref, useRef, useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';

const WEB = process.env.EXPO_OS === 'web';

/**
 * Only props with a place on the web too, where most go to the row and the
 * rest to its button. The hint and the actions are for Android alone: React
 * Native Web ignores both, and there the inner control is reached by itself.
 */
interface Props extends Pick<
  PressableProps,
  | 'accessibilityLabel'
  | 'accessibilityHint'
  | 'accessibilityActions'
  | 'onAccessibilityAction'
  | 'onPress'
  | 'onLongPress'
  | 'onPressOut'
  | 'onPointerMove'
  | 'onFocus'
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
 * button, so on the web the row's button is empty, a sibling of the
 * contents drawn beneath them: it takes the keyboard and screen readers,
 * while the row around both takes the pointer.
 */
export function ButtonWithControls({ ref, style, children, ...props }: Props) {
  const button = useRef<ComponentRef<typeof View>>(null);
  // Held down from the keyboard, which presses the button and not the row.
  const [keyDown, setKeyDown] = useState(false);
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
    // Presses are taken by a wrapper, not the row itself: as the row hands its focus on it loses
    // it, and React Native Web cancels a press on what loses focus.
    <Pressable {...pointed} {...NOT_FOCUSABLE} style={styles.noBox}>
      {({ hovered, pressed }) => (
        <View
          ref={ref}
          tabIndex={-1}
          onFocus={handFocusOn}
          style={[style({ hovered, pressed: pressed || keyDown }), styles.row]}
        >
          <Pressable
            ref={button}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            {...{ 'aria-describedby': describedBy }}
            onFocus={onFocus}
            // Enter and Space, and a screen reader's press; the row's own takes the pointer's.
            onPress={pointed.onPress}
            onPressIn={() => setKeyDown(true)}
            onPressOut={() => setKeyDown(false)}
            // React Native Web misses Space lifting outside any button, where the focus may have gone.
            onBlur={() => setKeyDown(false)}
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
