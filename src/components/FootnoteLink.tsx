import { Text } from '@reactive/silk-native';
import { type Href, Link, useRouter } from 'expo-router';
import type { MouseEvent } from 'react';
import { type GestureResponderEvent, StyleSheet } from 'react-native';

import { lineHeightOf } from '@/theme/theme';
import { touchPadding } from '@/theme/touch';

interface Props {
  /** Another screen of the app, without a trailing slash (GitHub Pages 404s on one). */
  readonly href: Href;
  /** Go back to the screen underneath, keeping its state, when there is one; else open `href`. */
  readonly back?: boolean;
  readonly children: string;
}

/** A quiet link to another screen, set like the footnotes beside it, and as easy to tap. */
export function FootnoteLink({ href, back, children }: Props) {
  const router = useRouter();
  return (
    <Link
      href={href}
      style={styles.target}
      onPress={(event) => {
        if (!back || !plainPress(event) || !router.canGoBack()) return;
        event.preventDefault();
        router.back();
      }}
    >
      <Text role="caption" tone="secondary" style={styles.link}>
        {children}
      </Text>
    </Link>
  );
}

/** A tap, or a left click with no modifier key: other clicks open `href` as the browser does. */
const plainPress = (event: MouseEvent<HTMLAnchorElement> | GestureResponderEvent) =>
  !('button' in event) ||
  (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey);

/** A link's press that goes with `go` in place of the link's own navigation on a plain press. */
export const onPlainPress =
  (go: () => void) => (event: MouseEvent<HTMLAnchorElement> | GestureResponderEvent) => {
    if (!plainPress(event)) return;
    event.preventDefault();
    go();
  };

const styles = StyleSheet.create({
  // On the link itself: a nested text can't take padding off the web.
  target: { paddingVertical: touchPadding(lineHeightOf('caption')) },
  link: { textDecorationLine: 'underline' },
});
