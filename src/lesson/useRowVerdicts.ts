/**
 * Stockfish's verdict on each row of a candidate list: the lesson's list and
 * the review's guide list judge their rows with it.
 */
import { useMemo } from 'react';

import { type EngineVerdict, engineVerdict } from '@/analysis/quality';
import type { Analysis } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import { useFinalAnalyses } from '@/resources/analysis';

import type { Uci } from './lesson';
import type { Candidate } from './select';

/**
 * Stockfish's verdict (`engineVerdict`) on each of `rows`' moves, which
 * `mover` plays from the position `line` reaches, as `side` sees it: from
 * `before`, that position's analysis, final or still deepening, so a move it
 * lists is judged as soon as it is listed and settles as it ends; and, for a
 * move it doesn't list, the final analysis already stored of where that
 * leads. The same map until a verdict changes, so a screen built from it
 * holds through each depth of a search that changes none.
 */
export function useRowVerdicts(
  line: readonly Uci[],
  rows: readonly Candidate[],
  before: Analysis | undefined,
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
