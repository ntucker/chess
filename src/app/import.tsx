import { useLocalSearchParams } from 'expo-router';

import { ImportPage } from '@/components/import/ImportPage';
import { first, type Param } from '@/components/searchParams';

/**
 * Import a game to open on the board, at `/import`; `?q=` fills the box, as
 * does what another app shares to the web app (its manifest's `share_target`)
 * or to the Android app (`sharePath`): the shared link, else the shared text
 * or file's text, which the box reads as it would a paste.
 */
export default function ImportRoute() {
  const { q, url, text } = useLocalSearchParams<Record<'q' | 'url' | 'text', Param>>();
  return <ImportPage q={first(q) || first(url) || first(text) || undefined} />;
}
