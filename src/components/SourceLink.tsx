import { HeaderButton } from '@/components/HeaderButton';
import { ExternalLink, opensUrl } from '@/components/ExternalLink';
import { Footnote } from '@/components/Footnote';
import { LicensesLink } from '@/components/LicensesLink';

/** Where Opening Night's source code lives. */
export const SOURCE_URL = 'https://github.com/ntucker/chess';

/** The GitHub mark, linking to the app's source. */
export function SourceLink() {
  return (
    <HeaderButton
      {...opensUrl(SOURCE_URL)}
      icon="logo-github"
      iconSize={20}
      accessibilityRole="link"
      accessibilityLabel="Source code on GitHub"
    />
  );
}

/**
 * A footnote linking to the source, where the header has no room for its
 * button, and to the licenses of the work the app ships.
 */
export function SourceFootnote() {
  return (
    <Footnote>
      <ExternalLink url={SOURCE_URL}>Source code on GitHub</ExternalLink>
      {' · '}
      <LicensesLink />
    </Footnote>
  );
}
