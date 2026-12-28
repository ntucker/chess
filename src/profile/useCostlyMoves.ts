import { useController, useDLE } from '@data-client/react';
import { use, useEffect, useEffectEvent } from 'react';

import { useHeldState } from '@/context/inFront';
import { useNeedsStockfish } from '@/engine/demand';
import { lastStep } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import { lessonOf } from '@/lesson/openings';
import { analysisError, getAnalysis, storedAnalyses, useSearch } from '@/resources/analysis';
import { type Judgements, keepJudgements, useJudgements } from '@/resources/judgements';
import { getTaughtMoves, type LessonId, LessonIndexContext } from '@/resources/lesson';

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

/** A move to look out for, and the one to play there. */
export interface LookOutMove extends CostlyMove {
  /** The lesson's move there, where one of the app's covers the position, else Stockfish's best. */
  readonly instead: Uci;
}

/**
 * The moves a learner keeps playing in `games` that cost them (`costlyMoves`),
 * as Stockfish finds them: one position at a time, behind every other search,
 * each move only once on this device (src/resources/judgements.ts). A move one
 * of the app's lessons teaches is left out, however it scores: the Stafford
 * Gambit's players know what it costs.
 */
export function useCostlyMoves(games: readonly ProfileGame[]) {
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
  for (const move of kept ? repeated : []) {
    if (kept![move.id]) continue;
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

  // A lesson is read only for a costly move, one at a time, and the move waits for it.
  let unread: LessonId | undefined;
  const judged: Judgements = { ...kept, ...fresh };
  const moves = costlyMoves(repeated, ({ id }) => judged[id]).flatMap((move): LookOutMove[] => {
    const { side, line, uci, played, best } = move;
    const lesson = lessonOf(index, side, played);
    if (!lesson) return [{ ...move, instead: best }];
    const teaches = ctrl.getResponse(getTaughtMoves, lesson, state).data;
    if (teaches) {
      const taught = teaches[lastStep(line).key] ?? [];
      return taught.includes(uci) ? [] : [{ ...move, instead: taught[0] ?? best }];
    }
    const error = ctrl.getError(getTaughtMoves, lesson, state);
    if (error) {
      failed.push({ error, retry: () => ctrl.invalidate(getTaughtMoves, lesson) });
      return [];
    }
    unread ??= lesson;
    left++;
    return [];
  });
  useDLE(getTaughtMoves, unread ?? null);

  return {
    /** The costliest first once all are found; until then each goes after those found, so they change places only once. */
    moves: left ? moves : costliestFirst(moves),
    /** Whether they repeat any move. */
    repeats: repeated.length > 0,
    /** How many moves are still to be checked, all of them until the device says which it has. */
    left: kept ? left : repeated.length,
    /** Why some moves could not be checked, if any. */
    failed,
  };
}
