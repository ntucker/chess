import { Text } from '@reactive/silk-native';
import { useId } from 'react';

import { spokenOnly } from '@/theme/narrow';

const WEB = process.env.EXPO_OS === 'web';

/**
 * A control's hint for screen readers, read after its label: what pressing
 * it does, or what its numbers mean. React Native Web ignores
 * `accessibilityHint`, so on the web the control is described by hidden text
 * instead: render the element it returns second (`hintText`) anywhere, inside
 * the control or beside it, or the description points at nothing.
 *
 * ```tsx
 * const [hinted, hintText] = useSpokenHint('Plays this move');
 * <Pressable accessibilityLabel="e4" {...hinted}>…{hintText}</Pressable>
 * ```
 */
export function useSpokenHint(hint: string | undefined) {
  const id = useId();
  if (!hint) return [{}, null] as const;
  const props = WEB ? { 'aria-describedby': id } : { accessibilityHint: hint };
  // aria-hidden keeps it out of the reading order; aria-describedby still reads it.
  const text = WEB ? (
    <Text nativeID={id} aria-hidden style={spokenOnly}>
      {hint}
    </Text>
  ) : null;
  return [props, text] as const;
}
