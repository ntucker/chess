import { useController, useDLE } from '@data-client/react';
import { use, useEffect, useEffectEvent, useState } from 'react';

import { useHeldState } from '@/context/inFront';
import { useNeedsStockfish } from '@/engine/demand';
import type { Uci } from '@/lesson/lesson';
import { analysisError, getAnalysis, storedAnalyses, useSearch } from '@/resources/analysis';
import { type Judgements, keepJudgements, useJudgements } from '@/resources/judgements';
import {
  getTaughtMoves,
  LessonIndexContext,
  type TaughtBy,
  type TaughtMoves,
} from '@/resources/lesson';

import type { Failure } from './failure';
import {
  type CostlyMove,
  costliestFirst,
  costlyMoves,
  type Judgement,
  judgeRepeated,
  type RepeatedMove,
  repeatedMoves,
} from './lookOut';
import type { ProfileGame } from './profile';
import { type Suggestion, suggestion, teachersOf } from './teaching';

/** A move to look out for, and the one to play there. */
export interface LookOutMove extends Omit<CostlyMove, 'played'>, Suggestion {}

/** What is known so far of the moves taught in a position. */
type TaughtAnswer =
  { readonly taught: TaughtMoves } | { readonly unread: TaughtBy } | { readonly failure: Failure };

/**
 * The moves a learner keeps playing in `games` that cost them (`costlyMoves`),
 * as Stockfish finds them: one position at a time, behind every other search,
 * none whose judgement the device still has (src/resources/judgements.ts). A move one
 * of the app's lessons teaches is left out, however it scores: the Stafford
 * Gambit's players know what it costs. While they aren't `listed` yet, their
 * order may still change.
 */
export function useCostlyMoves(games: readonly ProfileGame[], listed: boolean) {
  const ctrl = useController();
  const state = useHeldState();
  const index = use(LessonIndexContext);
  const kept = useJudgements();
  const repeated = repeatedMoves(games);

  const failed: Failure[] = [];
  // The first move not judged yet, whose search runs; the rest wait for it.
  let search: readonly Uci[] | undefined;
  let left = 0;
  // Those judged since the page opened, for the device to keep.
  const fresh: Record<RepeatedMove['id'], Judgement> = {};
  const analysisOf = (line: readonly Uci[]) => storedAnalyses(ctrl, 'stockfish', [line], state)[0];
  for (const move of repeated) {
    if (!kept || kept[move.id]) continue;
    const answer = judgeRepeated(move, analysisOf);
    if (!('search' in answer)) {
      fresh[move.id] = answer;
      continue;
    }
    const line = answer.search;
    const error = analysisError(ctrl, 'stockfish', line, state);
    if (error) {
      failed.push({ error, retry: () => ctrl.invalidate(getAnalysis, 'stockfish', line) });
      continue;
    }
    search ??= line;
    left++;
  }
  useNeedsStockfish(search !== undefined);
  useSearch('stockfish', search ?? null, { behind: true });

  // The judgements are worked out afresh at each render, always the same for one move.
  const keepFresh = useEffectEvent(() => void ctrl.fetch(keepJudgements, fresh));
  const freshIds = Object.keys(fresh).join();
  useEffect(() => {
    if (freshIds) keepFresh();
  }, [freshIds]);

  // The moves listed, by id, the costliest first: one found later goes below them, so no card moves.
  const [shown, setShown] = useState<readonly RepeatedMove['id'][]>([]);
  const places = new Map(shown.map((id, place) => [id, place]));
  const placeOf = ({ id }: RepeatedMove) => places.get(id) ?? places.size;
  const judged: Judgements = { ...kept, ...fresh };
  const costly = costliestFirst(costlyMoves(repeated, ({ id }) => judged[id])).sort(
    (a, b) => placeOf(a) - placeOf(b),
  );
  /** The moves taught where `move` is played, or the file to read next to know them. */
  const taughtFor = (move: CostlyMove): TaughtAnswer => {
    const { key, teachers } = teachersOf(index, move);
    for (const from of teachers) {
      const teaches = ctrl.getResponse(getTaughtMoves, from, state).data;
      const error = ctrl.getError(getTaughtMoves, from, state);
      if (error) return { failure: { error, retry: () => ctrl.invalidate(getTaughtMoves, from) } };
      if (!teaches) return { unread: from };
      if (teaches[key]) return { taught: teaches[key] };
    }
    return { taught: {} };
  };
  // Lessons are read only for a costly move, one at a time, and that move and those after it wait.
  let unread: TaughtBy | undefined;
  const moves: LookOutMove[] = [];
  for (const move of costly) {
    if (unread && !places.has(move.id)) {
      left++;
      continue;
    }
    const answer = taughtFor(move);
    if ('unread' in answer) {
      unread ??= answer.unread;
      left++;
    } else if ('failure' in answer) failed.push(answer.failure);
    else if (!answer.taught[move.uci])
      moves.push({ ...move, ...suggestion(index, move, answer.taught) });
  }
  // Spread, since TypeScript doesn't match so many ids and null to its two calls.
  useDLE(getTaughtMoves, ...(unread ? ([unread] as const) : ([null] as const)));

  const ids = moves.map(({ id }) => id);
  if (listed && ids.join() !== shown.join()) setShown(ids);

  return {
    /** The costliest first of those already judged when first `listed`, then the others as they are found. */
    moves,
    /** Whether they repeat any move. */
    repeats: repeated.length > 0,
    /** How many moves are still to be checked, all of them until the device says which it has. */
    left: kept ? left : repeated.length,
    /** Why some moves could not be checked, if any. */
    failed,
  };
}
