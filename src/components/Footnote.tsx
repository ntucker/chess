import { Text } from '@reactive/silk-native';
import type { ReactNode } from 'react';
import { Text as Span } from 'react-native';

/**
 * Small print with links in it, such as a lesson's credits. All of it sits
 * in one span, none straight in the paragraph: Android redoes a paragraph's
 * text each time the paragraph moves (a sheet sliding up) if any text sits
 * straight in it, and redone text of the same size loses its links'
 * underlines (facebook/react-native#58579). A span's text doesn't move with it.
 */
export function Footnote({ children }: { readonly children: ReactNode }) {
  return (
    <Text role="caption" tone="secondary">
      <Span>{children}</Span>
    </Text>
  );
}
