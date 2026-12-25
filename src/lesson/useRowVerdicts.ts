/**
 * Stockfish's verdict on each row of a candidate list: the lesson's list and
 * the review's guide list judge their rows with it.
 */
import { useMemo, useState } from 'react';

import { type EngineVerdict, engineVerdict } from '@/analysis/quality';
import { type Analysis, finalOnly, sketchOnly } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import { type MovesSearch, movesSearch, useAnalysis, useFinalAnalyses } from '@/resources/analysis';

import type { Uci } from './lesson';
import type { Candidate } from './select';

/**
 * Stockfish's verdict (`engineVerdict`) on each of `rows`' moves, which
 * `mover` plays from the position `line` reaches, as `side` sees it, and the
 * `searches` that judge the rows `analysis`, that position's, doesn't list
 * once it is final. The list's owner runs them (`verdictSearch`), one after
 * another: the rows a list shows from the start, all in one search, then the
 * rare ones.
 *
 * A row is judged as soon as a search of the position lists its move, once
 * final or deepened to a sketch, and settles as that search ends; or, where
 * none does, by the final analysis already stored of where the move leads.
 * The move a reviewed game `played` is in no `searches`: it is judged like
 * its label, by where it leads, so its row and its label agree. A move no
 * search lists any more keeps the verdict it last had there, marked `stale`,
 * until it is judged again.
 *
 * `verdicts` is the same map until one changes, so a screen built from it
 * holds through each depth of a search that changes none.
 */
export function useRowVerdicts({
  line,
  rows,
  played,
  analysis,
  mover,
  side,
}: {
  readonly line: readonly Uci[];
  readonly rows: readonly Candidate[];
  readonly played?: Uci;
  readonly analysis: Analysis | undefined;
  readonly mover: Color;
  readonly side: Color;
}): {
  readonly verdicts: ReadonlyMap<Uci, EngineVerdict>;
  readonly searches: readonly MovesSearch[];
} {
  const before = sketchOnly(analysis);
  const settled = finalOnly(analysis);
  const searchOf = (isRare: boolean) =>
    settled &&
    movesSearch(
      rows
        .filter(({ rare = false }) => rare === isRare)
        .map(({ move }) => move.uci)
        .filter((uci) => uci !== played && !settled.lines.some((listed) => listed.uci === uci)),
    );
  const common = searchOf(false);
  const rare = searchOf(true);
  const commonRest = sketchOnly(useAnalysis(common, line, false));
  const rareRest = sketchOnly(useAnalysis(rare, line, false));
  const rest = [...(commonRest?.lines ?? []), ...(rareRest?.lines ?? [])];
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
      (before && engineVerdict(before, afters[n], move.uci, mover, side, rest)) ??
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
  return { verdicts, searches: [common, rare].filter((search) => search !== undefined) };
}

interface Shown {
  readonly position: string;
  readonly verdicts: ReadonlyMap<Uci, EngineVerdict>;
}

const NONE: ReadonlyMap<Uci, EngineVerdict> = new Map();
