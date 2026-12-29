import { useController, useDLE } from '@data-client/react';
import { use, useEffect, useEffectEvent, useState } from 'react';

import { useHeldState } from '@/context/inFront';
import { useNeedsStockfish } from '@/engine/demand';
import { lastStep } from '@/game/replay';
import { cached } from '@/lesson/cache';
import type { PositionKey, Uci } from '@/lesson/lesson';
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
export interface LookOutMove extends CostlyMove, Suggestion {}

const NOT_TAUGHT: TaughtMoves = {};

/** The key of the position `line` gets to, replayed once: each depth of a search asks. */
const keyAfter = (line: readonly Uci[]) => cached(keys, line, '', () => lastStep(line).key);
const keys = new WeakMap<readonly Uci[], Map<string, PositionKey>>();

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

  // The moves shown, by id: one found later goes below them, until all are found.
  const [shown, setShown] = useState<readonly RepeatedMove['id'][]>([]);
  const places = new Map(shown.map((id, place) => [id, place]));
  const placeOf = ({ id }: RepeatedMove) => places.get(id) ?? places.size;
  const judged: Judgements = { ...kept, ...fresh };
  const costly = [...costliestFirst(costlyMoves(repeated, ({ id }) => judged[id]))].sort(
    (a, b) => placeOf(a) - placeOf(b),
  );
  // Lessons are read only for a costly move, one at a time, and that move and those after it wait.
  let unread: TaughtBy | undefined;
  const found = costly.flatMap((move): LookOutMove[] => {
    if (unread && !places.has(move.id)) {
      left++;
      return [];
    }
    const key = keyAfter(move.line);
    let taught = NOT_TAUGHT;
    for (const from of teachersOf(index, move)) {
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
      taught = teaches[key] ?? taught;
      if (taught !== NOT_TAUGHT) break;
    }
    return taught[move.uci] ? [] : [{ ...move, ...suggestion(index, move, taught) }];
  });
  // Spread, since TypeScript doesn't match so many ids and null to its two calls.
  useDLE(getTaughtMoves, ...(unread ? ([unread] as const) : ([null] as const)));

  const toCheck = kept ? left : repeated.length;
  const moves = toCheck ? found : costliestFirst(found);
  if (moves.map(({ id }) => id).join() !== shown.join()) setShown(moves.map(({ id }) => id));

  return {
    /** The costliest first once all are found; until then each goes after those shown. */
    moves,
    /** Whether they repeat any move. */
    repeats: repeated.length > 0,
    /** How many moves are still to be checked, all of them until the device says which it has. */
    left: toCheck,
    /** Why some moves could not be checked, if any. */
    failed,
  };
}
