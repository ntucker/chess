import { Input, type InputProps } from '@reactive/silk-native';
import { StyleSheet } from 'react-native';

/** How long a lookup stays the same before a site is asked for it. */
export const SETTLE_MS = 800;

/** A box for a player's name, typed as is: no capitals, corrections or spell check. */
export function NameInput(
  props: Pick<
    InputProps,
    | 'autoFocus'
    | 'value'
    | 'onChangeText'
    | 'onBlur'
    | 'invalid'
    | 'placeholder'
    | 'accessibilityLabel'
  >,
) {
  return (
    <Input
      {...props}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      style={styles.nameField}
    />
  );
}

const styles = StyleSheet.create({ nameField: { flex: 1, minWidth: 0 } });
