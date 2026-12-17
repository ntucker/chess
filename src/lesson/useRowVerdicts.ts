/**
 * Stockfish's verdict on each row of a candidate list: the lesson's list and
 * the review's guide list judge their rows with it.
 */
import { useMemo, useState } from 'react';

import { type EngineVerdict, engineVerdict } from '@/analysis/quality';
import { type Analysis, sketchOnly } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import { useFinalAnalyses } from '@/resources/analysis';

import type { Uci } from './lesson';
import type { Candidate } from './select';

/**
 * Stockfish's verdict (`engineVerdict`) on each of `rows`' moves, which
 * `mover` plays from the position `line` reaches, as `side` sees it: from
 * `before`, that position's analysis, final or deepening past a sketch, so a
 * move it lists is judged as soon as it is listed and settles as it ends;
 * and, for a move it doesn't list, the final analysis already stored of
 * where that leads. A move a deeper search no longer lists keeps the verdict
 * it last had there, marked `stale`, until it is judged again. The same map
 * until a verdict changes, so a screen built from it holds through each
 * depth of a search that changes none.
 */
export function useRowVerdicts(
  line: readonly Uci[],
  rows: readonly Candidate[],
  analysis: Analysis | undefined,
  mover: Color,
  side: Color,
): ReadonlyMap<Uci, EngineVerdict> {
  const before = sketchOnly(analysis);
  const afters = useFinalAnalyses(
    'stockfish',
    before ? rows.map(({ move }) => [...line, move.uci]) : [],
  );
  // The verdicts shown last at this position, kept across renders (react.dev,
  // "storing information from previous renders").
  const position = line.join(' ');
  const [shown, setShown] = useState<Shown>({ position, verdicts: NONE });
  const last = shown.position === position ? shown.verdicts : NONE;
  const judged = rows.flatMap(({ move }, n) => {
    const kept = last.get(move.uci);
    const verdict =
      (before && engineVerdict(before, afters[n], move.uci, mover, side)) ??
      (kept && { ...kept, stale: true as const });
    return verdict ? [[move.uci, verdict] as const] : [];
  });
  const judgedText = JSON.stringify(judged);
  const verdicts = useMemo(
    () => new Map<Uci, EngineVerdict>(JSON.parse(judgedText) as typeof judged),
    [judgedText],
  );
  if (shown.position !== position || shown.verdicts !== verdicts) {
    setShown({ position, verdicts });
  }
  return verdicts;
}

interface Shown {
  readonly position: string;
  readonly verdicts: ReadonlyMap<Uci, EngineVerdict>;
}

const NONE: ReadonlyMap<Uci, EngineVerdict> = new Map();
