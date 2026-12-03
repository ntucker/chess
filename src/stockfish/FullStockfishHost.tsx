import type { EngineViewRef } from '@/engine/EngineView';
import { HiddenHost } from '@/engine/HiddenHost';
import { useReportFullStockfishDownload } from '@/resources/download';

import { fullStockfish } from './engine';
import { LIVE_FOLDER, OUTDATED_NEEDS } from './fullFiles';

/**
 * Runs full Stockfish for as long as it's mounted, in a hidden web view, and
 * connects it to `fullStockfish`. Its 99 MB is too much for the app to hand
 * the web view as it does lite's, so the web view downloads the files from
 * the live site itself on its first start and keeps them in its cache; the
 * download's progress goes into the store (`Download`) for the opponent
 * picker to show.
 */
export function FullStockfishHost() {
  const report = useReportFullStockfishDownload();
  return (
    <HiddenHost
      engine={fullStockfish}
      start={startFull}
      onDownload={report}
      needs={OUTDATED_NEEDS}
    />
  );
}

const startFull = (view: EngineViewRef) => view.startFull(LIVE_FOLDER);
