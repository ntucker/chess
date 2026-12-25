// For tests only: analyses stored as if Stockfish had answered, or given up.
import type { Controller } from '@data-client/react';
import { act } from 'react';

import type { Analysis } from '@/evaluation/evaluation';

import { type AnalysisSearch, getAnalysis, PositionAnalysis, recordsOf } from './analysis';

/** Stores `value` in `controller` as `search`'s analysis of the position after `moves`: lite Stockfish's own unless named. */
export const storeAnalysis = (
  controller: Controller,
  moves: readonly string[],
  value: Analysis,
  search: AnalysisSearch = 'stockfish',
) =>
  act(async () => {
    void controller.set([PositionAnalysis], recordsOf(search, moves, value));
  });

/** Stores in `controller` that `search` gave up on the position after `moves`, with `error`. */
export const giveUp = (
  controller: Controller,
  search: AnalysisSearch,
  moves: readonly string[],
  error = new Error('gave up'),
) =>
  act(async () => {
    void controller.setError(getAnalysis, search, moves, error);
  });
