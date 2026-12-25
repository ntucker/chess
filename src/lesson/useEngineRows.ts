/** What the lesson asks Stockfish about the board's position, and the rows it lists of it. */
import { useMemo } from 'react';

import { useAnalysis } from '@/resources/analysis';

import { type LessonMode, listedEngineMoves, showsStockfish } from './guidance';
import type { Uci } from './lesson';
import { engineCandidates } from './select';
import type { LessonView } from './view';

/**
 * Stockfish's analysis of the board's position (`view`, after `line`),
 * whatever engine judges the bar, deepening while it runs, and the rows of
 * its moves the list shows (`top`), both from the analysis the move labels
 * read. A mode that shows none of it asks for nothing (`showsStockfish`).
 */
export function useEngineRows({
  view,
  line,
  mode,
  picking,
}: {
  readonly view: LessonView;
  readonly line: readonly Uci[];
  readonly mode: LessonMode;
  readonly picking: boolean;
}) {
  const analysis = useAnalysis('stockfish', showsStockfish(mode) ? line : null);
  const lines = analysis?.lines;
  const final = analysis?.final;
  const { key } = view;
  const rows = useMemo(() => (lines ? engineCandidates(key, lines) : []), [key, lines]);
  // The same rows until one of these changes, as the rows built from them are.
  const top = useMemo(
    () => listedEngineMoves(view, mode, picking, rows, final),
    [view, mode, picking, rows, final],
  );
  return { analysis, top };
}
