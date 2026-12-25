import type { Theme } from '@reactive/silk-core';
import { oklch } from '@reactive/silk-core/color';
import type { ViewStyle } from 'react-native';

import { themes } from './theme';

const { raised } = themes.light.semantic.shadow;
/**
 * How far below a raised Surface its shadow reaches, which is its longest
 * way: the room to leave it inside a clip. Its size is the theme's
 * `shadow.raised`, the same in both schemes, whose blur Silk halves for
 * React Native.
 */
export const RAISED_SHADOW_REACH = raised.offsetY + raised.blur / 2;

const SHADOW_INK = oklch(0, 0, 0);

/** The shadow of a small pill lifted off what is around it, closer in than a raised Surface's. */
export const pillShadow = ({ semantic }: Theme): ViewStyle => ({
  shadowColor: SHADOW_INK,
  shadowOpacity: semantic.shadow.raised.opacity,
  shadowRadius: 6,
  shadowOffset: { width: 0, height: 2 },
  // What Android draws the shadow from, in place of the radius and offset.
  elevation: 2,
});
