import { useLocalSearchParams } from 'expo-router';

import { ImportPage } from '@/components/import/ImportPage';

/** Import a game to open on the board, at `/import`; `?q=` fills the box. */
export default function ImportRoute() {
  const { q } = useLocalSearchParams<{ q?: string | string[] }>();
  return <ImportPage q={Array.isArray(q) ? q[0] : q} />;
}
