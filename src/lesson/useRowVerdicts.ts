/**
 * Stockfish's verdict on each row of a candidate list: the lesson's list and
 * the review's guide list judge their rows with it.
 */
import { useMemo, useState } from 'react';

import { type EngineVerdict, engineVerdict } from '@/analysis/quality';
import { type Analysis, finalOnly, isFinal, sketchOnly } from '@/evaluation/evaluation';
import type { Color } from '@/game/replay';
import {
  type MovesSearch,
  movesSearch,
  useFinalAnalyses,
  useMoveAnalyses,
} from '@/resources/analysis';

import type { Uci } from './lesson';
import type { Candidate } from './select';

/**
 * Stockfish's verdict (`engineVerdict`) on each of `rows`' moves, which
 * `mover` plays from the position `line` reaches, as `side` sees it, and the
 * `searches` that still have rows to judge: those `analysis`, that
 * position's, doesn't list once it is final. The list's owner runs them
 * (`verdictSearch`), one after another: the rows a list shows from the
 * start, all in one search, then the rare ones. A row that joins the list
 * later is searched without those already judged, which keep their verdicts.
 *
 * A row is judged as soon as a search of the position lists its move, once
 * final or deepened to a sketch, and settles as that search ends; until
 * then, the final analysis of where the move leads judges it if the store
 * has one (`engineVerdict`). The move a reviewed game `played` is in no
 * `searches`: it is judged like its label, by where it leads, so its row and
 * its label agree. A move no search lists any more keeps the verdict it last
 * had there, marked `stale`, until it is judged again.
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
  const owns = useMoveAnalyses(
    line,
    rows.map(({ move }) => move.uci),
  );
  const waiting = rows.filter(
    ({ move: { uci } }, n) =>
      settled &&
      uci !== played &&
      !isFinal(owns[n]) &&
      !settled.lines.some((listed) => listed.uci === uci),
  );
  const searches = [waiting.filter(({ rare }) => !rare), waiting.filter(({ rare }) => rare)]
    .filter((together) => together.length > 0)
    .map((together) => movesSearch(together.map(({ move }) => move.uci)));
  const afters = useFinalAnalyses(
    'stockfish',
    before ? rows.map(({ move }) => [...line, move.uci]) : [],
  );
  // The verdicts shown last at this position, kept across renders (react.dev,
  // "storing information from previous renders").
  const position = line.join(' ');
  const [shown, setShown] = useState<Shown>({ position, verdicts: NONE });
  const last = shown.position === position ? shown.verdicts : NONE;
  const judged = rows.flatMap(({ move: { uci } }, n) => {
    const kept = last.get(uci);
    const own = uci === played ? undefined : sketchOnly(owns[n]);
    const verdict =
      (before && engineVerdict(before, afters[n], uci, mover, side, own)) ??
      (kept && { ...kept, stale: true as const });
    return verdict ? [[uci, verdict] as const] : [];
  });
  const judgedText = JSON.stringify(judged);
  const verdicts = useMemo(
    () => new Map<Uci, EngineVerdict>(JSON.parse(judgedText) as typeof judged),
    [judgedText],
  );
  if (shown.position !== position || shown.verdicts !== verdicts) {
    setShown({ position, verdicts });
  }
  return { verdicts, searches };
}

interface Shown {
  readonly position: string;
  readonly verdicts: ReadonlyMap<Uci, EngineVerdict>;
}

const NONE: ReadonlyMap<Uci, EngineVerdict> = new Map();
