// For tests only: analyses stored as if Stockfish had answered.
import type { Controller } from '@data-client/react';
import { act } from 'react';

import type { Analysis } from '@/evaluation/evaluation';

import { analysisKey, type AnalysisSearch, PositionAnalysis } from './analysis';

/** Stores `value` in `controller` as `search`'s analysis of the position after `moves`: lite Stockfish's own unless named. */
export const storeAnalysis = (
  controller: Controller,
  moves: readonly string[],
  value: Analysis,
  search: AnalysisSearch = 'stockfish',
) =>
  act(async () => {
    const args = analysisKey(search, moves);
    controller.set(PositionAnalysis, args, { ...args, ...value });
  });
