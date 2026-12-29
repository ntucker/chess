import { Text } from '@reactive/silk-native';
import { type Href, Link } from 'expo-router';
import { StyleSheet } from 'react-native';

import { onPlainPress } from '@/components/navigation';
import { lineHeightOf, typography } from '@/theme/theme';
import { touchPadding } from '@/theme/touch';

interface Props {
  /** Another screen of the app, without a trailing slash (GitHub Pages 404s on one). */
  readonly href: Href;
  /** What a plain press does in place of opening `href`. */
  readonly go?: () => void;
  readonly children: string;
}

/** A quiet link to another screen, set like the footnotes beside it, and as easy to tap. */
export function FootnoteLink({ href, go, children }: Props) {
  return (
    <Link href={href} style={styles.target} onPress={go && onPlainPress(go)}>
      <Text role="caption" tone="secondary" style={styles.link}>
        {children}
      </Text>
    </Link>
  );
}

const styles = StyleSheet.create({
  target: {
    // On the link itself: a nested text can't take padding off the web.
    paddingVertical: touchPadding(lineHeightOf('caption')),
    // As the text in it has: on the web the link's own font sets the line's height too.
    fontSize: typography.caption.size,
    lineHeight: lineHeightOf('caption'),
  },
  link: { textDecorationLine: 'underline' },
});
