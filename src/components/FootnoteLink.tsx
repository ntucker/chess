import { Text } from '@reactive/silk-native';
import { type Href, Link, useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';

import { isPlainPress } from '@/components/navigation';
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
        if (!back || !isPlainPress(event) || !router.canGoBack()) return;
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

const styles = StyleSheet.create({
  // On the link itself: a nested text can't take padding off the web.
  target: { paddingVertical: touchPadding(lineHeightOf('caption')) },
  link: { textDecorationLine: 'underline' },
});
