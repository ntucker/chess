import type { Theme } from '@reactive/silk-core';
import { mapShadow } from '@reactive/silk-native';
import type { ViewStyle } from 'react-native';

import { themes } from './theme';

const { shadowOffset, shadowRadius } = mapShadow(themes.light, 'raised');
/**
 * How far below a raised Surface its shadow reaches, which is its longest
 * way: the room to leave it inside a clip. The theme gives the shadow one
 * size in both schemes.
 */
export const RAISED_SHADOW_REACH = shadowOffset!.height + shadowRadius!;

/** The shadow of a small pill lifted off what is around it: a raised Surface's, closer in. */
export const pillShadow = (theme: Theme): ViewStyle => ({
  ...mapShadow(theme, 'raised'),
  shadowRadius: 6,
  shadowOffset: { width: 0, height: 2 },
  // What Android draws the shadow from, in place of the radius and offset.
  elevation: 2,
});
