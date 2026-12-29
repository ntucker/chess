import { useController, useDLE } from '@data-client/react';
import { use, useEffect, useEffectEvent, useState } from 'react';

import { useHeldState } from '@/context/inFront';
import { useNeedsStockfish } from '@/engine/demand';
import { lastStep } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import { lessonOf } from '@/lesson/openings';
import { analysisError, getAnalysis, storedAnalyses, useSearch } from '@/resources/analysis';
import { type Judgements, keepJudgements, useJudgements } from '@/resources/judgements';
import {
  getTaughtMoves,
  type LessonId,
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

/** A move to look out for, and the one to play there. */
export interface LookOutMove extends CostlyMove {
  /** Stockfish's best, or where the app's lessons cover the position and don't teach that, a move they do. */
  readonly instead: Uci;
  /** The lesson that teaches `instead`, else the one the game is in after the move, if any: its review reads that guide. */
  readonly lesson?: LessonId;
}

const NOT_TAUGHT: TaughtMoves = {};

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

  // The ids of the moves shown last with none left to check, which keep their places from then on
  // while more games bring more to check.
  const [settled, setSettled] = useState<readonly string[]>([]);
  // In the order they were judged, so that each goes after those already found.
  const judged: Judgements = { ...kept, ...fresh };
  const byId = new Map(repeated.map((move) => [move.id, move]));
  const inOrder = Object.keys(judged).flatMap((id) => byId.get(id) ?? []);
  // Lessons are read only for a costly move, one at a time, and that move and those after it wait.
  let unread: TaughtBy | undefined;
  const moves = costlyMoves(inOrder, ({ id }) => judged[id]).flatMap((move): LookOutMove[] => {
    if (unread && !settled.includes(move.id)) {
      left++;
      return [];
    }
    const { side, line, orders, uci, played, best } = move;
    // What several guides say of a position is in their side's file; one that a single guide has,
    // in its lesson, which not every order of moves there leads to.
    const lessons = orders.flatMap((order) => lessonOf(index, side, order) ?? []);
    let taught = NOT_TAUGHT;
    for (const from of new Set<TaughtBy>([side, ...lessons])) {
      const teaches = ctrl.getResponse(getTaughtMoves, from, state).data;
      const error = ctrl.getError(getTaughtMoves, from, state);
      if (error) {
        failed.push({ error, retry: () => ctrl.invalidate(getTaughtMoves, from) });
        return [];
      }
      if (!teaches) {
        unread = from;
        left++;
        return [];
      }
      taught = teaches[lastStep(line).key] ?? taught;
      if (taught !== NOT_TAUGHT) break;
    }
    if (taught[uci]) return [];
    const instead = taught[best] ? best : (Object.keys(taught)[0] ?? best);
    const playedIn = lessonOf(index, side, played);
    const teachers = taught[instead] ?? [];
    const lesson = playedIn && teachers.includes(playedIn) ? playedIn : (teachers[0] ?? playedIn);
    return [{ ...move, instead, lesson }];
  });
  // Spread, since TypeScript doesn't match so many ids and null to its two calls.
  useDLE(getTaughtMoves, ...(unread ? ([unread] as const) : ([null] as const)));

  const toCheck = kept ? left : repeated.length;
  const place = ({ id }: LookOutMove) => {
    const n = settled.indexOf(id);
    return n < 0 ? settled.length : n;
  };
  const inPlace = toCheck ? [...moves].sort((a, b) => place(a) - place(b)) : costliestFirst(moves);
  if (!toCheck && inPlace.map(({ id }) => id).join() !== settled.join())
    setSettled(inPlace.map(({ id }) => id));

  return {
    /** The costliest first once all are found; until then each goes after those shown. */
    moves: inPlace,
    /** Whether they repeat any move. */
    repeats: repeated.length > 0,
    /** How many moves are still to be checked, all of them until the device says which it has. */
    left: toCheck,
    /** Why some moves could not be checked, if any. */
    failed,
  };
}
