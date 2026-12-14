/**
 * Stockfish's verdict on each row of a candidate list, from the stored final
 * analyses: the lesson's list and the review's guide list judge their rows
 * with it.
 */
import { useMemo } from 'react';

import { type EngineVerdict, engineVerdict } from '@/analysis/quality';
import type { FinalAnalysis } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import { useFinalAnalyses } from '@/resources/analysis';

import type { Uci } from './lesson';
import type { Candidate } from './select';

/**
 * Stockfish's verdict (`engineVerdict`) on each of `rows`' moves, which
 * `mover` plays from the position `line` reaches, as `side` sees it: from
 * `before`, that position's final analysis, and, for a move it doesn't list,
 * the final analysis already stored of where that leads. The lesson's list
 * and the review's judge their rows with it. The same map until a verdict
 * changes, so a screen built from it holds through each depth of a search
 * that changes none.
 */
export function useRowVerdicts(
  line: readonly Uci[],
  rows: readonly Candidate[],
  before: FinalAnalysis | undefined,
  mover: Color,
  side: Color,
): ReadonlyMap<Uci, EngineVerdict> {
  const afters = useFinalAnalyses(
    'stockfish',
    before ? rows.map(({ move }) => [...line, move.uci]) : [],
  );
  const judged = rows.flatMap(({ move }, n) => {
    const verdict = before && engineVerdict(before, afters[n], move.uci, mover, side);
    return verdict ? [[move.uci, verdict] as const] : [];
  });
  const judgedText = JSON.stringify(judged);
  return useMemo(
    () => new Map<Uci, EngineVerdict>(JSON.parse(judgedText) as typeof judged),
    [judgedText],
  );
}
