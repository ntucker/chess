import createIconSet from '@expo/vector-icons/createIconSet';

import icons from '@/assets/fonts/Icons.json';

/**
 * The app's icons: Ionicons' glyphs that `ICONS` in scripts/make-icon-font.py
 * names, from a font of only those (11 KB, where all of Ionicons is 390 KB).
 * Takes Ionicons' props; a name the font lacks is a type error.
 *
 * ```tsx
 * <Icon name="chevron-forward" size={16} color={ink} />
 * ```
 */
export const Icon = createIconSet(icons.glyphs, 'app-icons', require('@/assets/fonts/Icons.ttf'));

/** An icon's name: one of the glyphs `Icon`'s font holds. */
export type IconName = keyof typeof icons.glyphs;
