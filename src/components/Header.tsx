import { Inline, Pressable, Separator, Text } from '@reactive/silk-native';
import { Link } from 'expo-router';
import type { ComponentProps, ReactElement } from 'react';
import { Image, View } from 'react-native';

import { BackButton, type BackStep } from '@/components/BackButton';
import { Eyebrow } from '@/components/Eyebrow';
import { HeaderButton } from '@/components/HeaderButton';
import { InstallUpdate } from '@/components/InstallUpdate';
import { LichessAccount } from '@/components/LichessAccount';
import { onPlainPress, useGoHome, usePushUnlessNavigating } from '@/components/navigation';
import { Notation } from '@/components/Notation';
import { CHEVRON_WIDTH, type Destination, PlaceLink } from '@/components/PlaceLink';
import { SourceLink } from '@/components/SourceLink';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { Tip } from '@/components/Tip';
import {
  NARROW_CSS_LOADS,
  narrowCalc,
  type NarrowLength,
  narrowLength,
  narrowStyles,
} from '@/theme/narrow';
import { NarrowOnly, useNarrowPart, useNarrowStyles } from '@/theme/Narrow';
import { HEADER_HEIGHT } from '@/theme/sideBySide';
import { fonts } from '@/theme/theme';
import { Icon, type IconName } from '@/components/Icon';

/** Where the page is: a name, such as the lesson's line, and its parent, such as the line it branches from. */
export interface Place {
  readonly name: string;
  readonly parent?: string;
}

export interface HeaderProps {
  /** Where the page is. On a narrow page it takes the app name's place. */
  readonly place?: Place;
  /**
   * A wide page shows its `place` too, after the app's name in the
   * tagline's stead, as the lesson does, where the place is how to get around.
   */
  readonly placeBesideName?: boolean;
  /** The place links to the screen listing the others (`PlaceLink`). */
  readonly placeLink?: Destination;
  /**
   * The page sits on top of another, or on an entry of its own history: a
   * back button leads first, back to the page underneath (or to its `href`
   * when nothing is), or a step back the page takes itself (`BackButton`).
   */
  readonly back?: Destination | BackStep;
  /**
   * A narrow page's one button of its own, such as the lesson's settings.
   * It takes the source link's place, so the page links to the source
   * elsewhere, such as in the lesson's settings sheet (`SourceFootnote`). A
   * wide page shows what it opens itself, and no button shows.
   */
  readonly narrowButton?: NarrowButton;
  /** The page offers to import a game: an icon at the header's end opens the Import page. */
  readonly importsGames?: boolean;
  /** The logo starts the board over from its start position; without it, the logo leads home. */
  readonly onRestart?: () => void;
  /** The logo's way home, in place of a move within the app (`useGoHome`). */
  readonly onHome?: () => void;
}

/** A narrow header's button: an icon, named for screen readers, that opens something. */
export interface NarrowButton {
  readonly icon: IconName;
  readonly label: string;
  readonly onPress: () => void;
  /** What it opens holds the theme choice and the lichess account, so the narrow header leaves out their buttons. */
  readonly holdsHeaderChoices?: boolean;
}

/**
 * The wordmark (the logo, which starts over or leads home, the name in the
 * display serif, and the tagline, or the `place` beside the name), with the
 * theme button and a link to the source at the far end. On a narrow page it's
 * one slim row: a smaller logo, the `place` (or the name, when there is
 * none), and no tagline. A page on top of another starts with a back button.
 */
export function Header({
  place,
  placeBesideName,
  placeLink,
  back,
  narrowButton,
  importsGames,
  onRestart,
  onHome,
}: HeaderProps) {
  const styles = useNarrowStyles(STYLES);
  const part = useNarrowPart();
  const besideName = Boolean(place && placeBesideName);
  // Dimmed in the image, not by a style function: `HomeLink`'s `Link asChild` drops one.
  const logo: ComponentProps<typeof Pressable>['children'] = ({ pressed, hovered }) => (
    <Image
      source={require('@/assets/images/logo-mark.png')}
      style={[styles.logo, (pressed || hovered) && styles.dimmed]}
      accessibilityIgnoresInvertColors
    />
  );
  return (
    <Inline gap="2" align="center" justify="between" wrap="nowrap">
      <Inline gap="3" align="center" wrap="nowrap" style={styles.brand}>
        {back ? <BackButton {...back} /> : null}
        {onRestart ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start over"
            // Not the press event: `onRestart` takes nothing.
            onPress={() => onRestart()}
            style={styles.logoButton}
          >
            {logo}
          </Pressable>
        ) : (
          <HomeLink onHome={onHome}>
            <Pressable accessibilityRole="link" accessibilityLabel="Home" style={styles.logoButton}>
              {logo}
            </Pressable>
          </HomeLink>
        )}
        <Text
          role="heading"
          accessibilityRole="header"
          {...part(Boolean(place) && 'wide-only', styles.wordmark)}
        >
          Opening Night
        </Text>
        {besideName ? (
          <View {...part('wide-only')}>
            <Separator orientation="vertical" style={styles.rule} />
          </View>
        ) : null}
        {place ? <PlaceName {...place} link={placeLink} besideName={besideName} /> : null}
      </Inline>
      <Inline gap="3" align="center" wrap="nowrap">
        {/* The place beside the name takes the tagline's room. */}
        {besideName ? null : (
          <Inline gap="3" align="center" wrap="nowrap" {...part('wide-only')}>
            <Text role="caption" tone="secondary" style={styles.tagline}>
              Learn your lines
            </Text>
            <Separator orientation="vertical" style={styles.rule} />
          </Inline>
        )}
        <InstallUpdate />
        {importsGames ? <ImportButton /> : null}
        <ThemeSwitch wideOnly={narrowButton?.holdsHeaderChoices} />
        <View {...part(Boolean(narrowButton?.holdsHeaderChoices) && 'wide-only')}>
          <LichessAccount />
        </View>
        <View {...part(Boolean(narrowButton) && 'wide-only')}>
          <SourceLink />
        </View>
        {narrowButton ? (
          <NarrowOnly>
            <HeaderButton
              icon={narrowButton.icon}
              iconSize={19}
              accessibilityRole="button"
              accessibilityLabel={narrowButton.label}
              onPress={narrowButton.onPress}
            />
          </NarrowOnly>
        ) : null}
      </Inline>
    </Inline>
  );
}

/**
 * Makes its pressable the logo's link home (`onHome`, else `useGoHome`) where the page
 * can't start over: a real link on the web, so the keyboard opens it and a
 * modified click opens a new tab.
 */
function HomeLink({
  onHome,
  children,
}: {
  readonly onHome?: () => void;
  readonly children: ReactElement;
}) {
  const goHome = useGoHome();
  return (
    <Link href="/" asChild onPress={onPlainPress(onHome ?? goHome)}>
      {children}
    </Link>
  );
}

/** The header's Import icon: opens the page that imports a game to review. */
function ImportButton() {
  const push = usePushUnlessNavigating();
  return (
    <Tip tip="Import a game">
      <HeaderButton
        face={importIcon}
        accessibilityRole="button"
        accessibilityLabel="Import a game"
        onPress={() => push('/import')}
      />
    </Tip>
  );
}

/**
 * The Import icon, lifted so its tray sits in the button's middle: the eye
 * reads the tray as the icon and the arrow's tail as poking out of it.
 * Ionicons centers tray and tail together, which leaves the tray's middle an
 * eighth of the icon's size low.
 */
const importIcon = (ink: string) => (
  <Icon name="download-outline" size={IMPORT_ICON_SIZE} color={ink} style={LIFT_TO_TRAY} />
);

const IMPORT_ICON_SIZE = 20;

const LIFT_TO_TRAY = { transform: [{ translateY: -IMPORT_ICON_SIZE / 8 }] };

/**
 * The page's place: its parent as an eyebrow over its name in the display
 * serif, both in the logo's height. A narrow page shows it alone, a wide one
 * only `besideName`. On a narrow page a long name shrinks to fit its one
 * line rather than lose its end, as far as `fitted` can tell (natively, as
 * far as the text's own fitting can); a wide one's ends in an ellipsis. With
 * a `link`, it opens the screen listing the other places (`PlaceLink`).
 */
function PlaceName({
  name,
  parent,
  link,
  besideName,
}: Place & { readonly link?: Destination; readonly besideName: boolean }) {
  const styles = useNarrowStyles(STYLES);
  const part = useNarrowPart();
  const nameStyle = parent ? styles.nameUnderParent : styles.nameAlone;
  const fontSize = fitted(
    name,
    parent ? PLACE_TYPE.underParent : PLACE_TYPE.alone,
    link ? CHEVRON_WIDTH : 0,
  );
  return (
    <View {...part(besideName ? 'place-beside-name' : 'place', styles.place)}>
      <PlaceLink to={link}>
        {(active) => (
          <View style={styles.placeText}>
            {parent ? (
              <Eyebrow
                tone={active ? 'primary' : 'secondary'}
                numberOfLines={1}
                style={styles.parent}
              >
                {parent}
              </Eyebrow>
            ) : null}
            <Text
              role="heading"
              accessibilityRole="header"
              numberOfLines={1}
              {...nativeFit(nameStyle.fontSize)}
              tone={active ? 'primary' : undefined}
              style={[styles.name, nameStyle, fontSize !== undefined && { fontSize }]}
            >
              <Notation>{name}</Notation>
            </Text>
          </View>
        )}
      </PlaceLink>
    </View>
  );
}

/** The parent's line, over the name's. */
const PARENT_LINE = 11;

/** The place's type. */
export const PLACE_TYPE = {
  /** The name's largest size under a parent, in the header's height less the parent's line. */
  underParent: narrowLength('place-size', 20),
  /** Alone, in the header's height: room for descenders a line as tall as the font clips. */
  alone: narrowLength('place-alone-size', 22),
  /** The smallest size a name shrinks to; past it, it ends in an ellipsis. */
  smallest: 12,
  /**
   * An estimate of a name's width per character, in ems: the widest that
   * names of 30 or more characters run (about 0.46 in the shipped lessons),
   * with a little to spare. A name that runs wider ends in an ellipsis;
   * shorter names may, but they fit without shrinking.
   */
  emPerCharacter: 0.48,
};

/**
 * A font size up to `largest` pixels at which `text` fits the place's own
 * width (narrow.css makes it a size container on a narrow page) less
 * `reserved` pixels, reckoned from its length since nothing measures text
 * before it's drawn. A wide page's place is no container, so `cqw` reads the
 * window's width there, and the name takes `largest`.
 */
function fitted(text: string, largest: NarrowLength, reserved: number) {
  if (!NARROW_CSS_LOADS) return undefined;
  const ems = Math.max(text.length * PLACE_TYPE.emPerCharacter, 1);
  return narrowCalc(
    `clamp(${PLACE_TYPE.smallest}px, (100cqw - ${reserved}px) / ${ems}, ${largest.css})`,
    largest.wide,
  );
}

/**
 * Off the web, a long name shrinks to fit by the text's own fitting, from its
 * largest size (its style's, as `fitted` leaves it there) down to the smallest.
 */
const nativeFit = (largest: number) =>
  NARROW_CSS_LOADS
    ? {}
    : { adjustsFontSizeToFit: true, minimumFontScale: PLACE_TYPE.smallest / largest };

const LOGO_RADIUS = 10;

const STYLES = narrowStyles((px) => ({
  // Fills the header but gives way to the source link, so the place gets what's left.
  brand: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  logo: { width: px(HEADER_HEIGHT), height: px(HEADER_HEIGHT), borderRadius: LOGO_RADIUS },
  // Rounded like the logo, so the focus ring follows its corners.
  logoButton: { borderRadius: LOGO_RADIUS },
  // An image has no ink to light up, as the header's icon buttons do, so it dims.
  dimmed: { opacity: 0.85 },
  wordmark: {
    fontFamily: fonts.display,
    fontSize: px(narrowLength('wordmark-size', 26)),
    letterSpacing: 0.2,
  },
  // Takes the width the brand leaves, since a size container has none of its own.
  place: { flex: 1, minWidth: 0 },
  placeText: { flexShrink: 1, minWidth: 0 },
  parent: { fontSize: 10, lineHeight: PARENT_LINE, letterSpacing: 1.2 },
  name: { fontFamily: fonts.display },
  nameUnderParent: {
    fontSize: px(PLACE_TYPE.underParent),
    lineHeight: px(HEADER_HEIGHT.minus(PARENT_LINE)),
  },
  nameAlone: { fontSize: px(PLACE_TYPE.alone), lineHeight: px(HEADER_HEIGHT) },
  tagline: { fontFamily: fonts.displayItalic, fontSize: 17 },
  rule: { height: 18, alignSelf: 'center' },
}));
