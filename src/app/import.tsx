import { useLocalSearchParams } from 'expo-router';

import { ImportPage } from '@/components/import/ImportPage';
import { sharedText } from '@/import/share';

type Param = string | string[] | undefined;

/**
 * Import a game to open on the board, at `/import`; `?q=` fills the box, as
 * does what another app shares to the web app (`url`, `text`: `sharedText`).
 */
export default function ImportRoute() {
  const { q, url, text } = useLocalSearchParams<{ q?: Param; url?: Param; text?: Param }>();
  return <ImportPage q={sharedText({ q: first(q), url: first(url), text: first(text) })} />;
}

const first = (param: Param) => (Array.isArray(param) ? param[0] : param);
