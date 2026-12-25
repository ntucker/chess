/** The search the lesson's list needs next for its verdicts. */
import { useController } from '@data-client/react';

import type { MoveQuality } from '@/analysis/quality';
import { useHeldState } from '@/context/inFront';
import { analysisError, type MovesSearch, searchState, useSearch } from '@/resources/analysis';

import { type Guidance, judgedList, verdictSearch } from './guidance';
import type { Uci } from './lesson';

/**
 * Runs the search the verdicts of the list `shown` at `line` need next
 * (`verdictSearch`), from the `searches` its rows wait on (`useRowVerdicts`):
 * once the board's own analysis is `final` and the move that led to it has
 * its label (`quality`). In Practice, which asks for no analysis
 * (`showsStockfish`), `final` never comes and it searches nothing.
 */
export function useVerdictSearch({
  shown,
  line,
  searches,
  rareShown,
  final,
  quality,
}: {
  readonly shown: Guidance;
  readonly line: readonly Uci[];
  readonly searches: readonly MovesSearch[];
  readonly rareShown: boolean;
  readonly final: boolean | undefined;
  readonly quality: MoveQuality | undefined;
}) {
  const ctrl = useController();
  const state = useHeldState();
  // The label needs the position before too. If that search gave up, the
  // label never comes, so don't wait for it.
  const labelled =
    line.length === 0 ||
    quality !== undefined ||
    analysisError(ctrl, 'stockfish', line.slice(0, -1), state) !== undefined;
  const next = verdictSearch(judgedList(shown), {
    line,
    searches,
    rareShown,
    ready: final && labelled,
    stateOf: (search, at) => searchState(ctrl, search, at, state),
  });
  useSearch(next?.search, next?.line ?? null);
}
