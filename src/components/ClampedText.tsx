import { Text, type TextProps } from '@reactive/silk-native';

/**
 * Text cut to `numberOfLines` (one unless given), ending in an ellipsis where
 * it runs out of room. On the web, a mouse resting on text that was cut shows
 * all of it in place, over what's around it (`ClampedText.web.tsx`); a phone
 * has no resting mouse.
 */
export function ClampedText({ numberOfLines = 1, ...text }: TextProps) {
  return <Text numberOfLines={numberOfLines} {...text} />;
}
