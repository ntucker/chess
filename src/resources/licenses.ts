import { Endpoint } from '@data-client/rest';

import { explainLoadFailure } from '@/files/newVersion';
import type { NoticeId } from '@/licenses/notices';

/**
 * Each notice's license text (`yarn licenses` copies them), loaded only when
 * asked for. Metro needs a literal path in each `import()`.
 */
const TEXTS: Record<NoticeId, () => Promise<{ default: string }>> = {
  stockfish: () => import('@/assets/licenses/stockfish.json'),
  patricia: () => import('@/assets/licenses/patricia.json'),
  maia: () => import('@/assets/licenses/maia.json'),
  celtic: () => import('@/assets/licenses/celtic.json'),
  chessground: () => import('@/assets/licenses/chessground.json'),
  chessops: () => import('@/assets/licenses/chessops.json'),
  'dm-serif-display': () => import('@/assets/licenses/dm-serif-display.json'),
  'instrument-sans': () => import('@/assets/licenses/instrument-sans.json'),
  'dm-mono': () => import('@/assets/licenses/dm-mono.json'),
  ionicons: () => import('@/assets/licenses/ionicons.json'),
};

/**
 * A notice's license text, as its file has it (src/licenses/notices.ts). It
 * ships with the app and never changes, so it is kept for as long as the app
 * runs. On the web it fails with a NewVersionError once a newer deploy has
 * removed its file.
 *
 * ```ts
 * const text = useSuspense(getLicenseText, 'stockfish');
 * ```
 */
export const getLicenseText = new Endpoint(
  async (id: NoticeId) => {
    const file = await TEXTS[id]().catch(async (error: unknown) => {
      throw await explainLoadFailure(error);
    });
    return file.default;
  },
  { name: 'getLicenseText', dataExpiryLength: Infinity },
);
