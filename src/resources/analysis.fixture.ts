// For tests only: analyses stored as if Stockfish had answered.
import type { Controller } from '@data-client/react';
import { act } from 'react';

import type { Analysis } from '@/evaluation/evaluation';

import { PositionAnalysis } from './analysis';

/** Stores `value` in `controller` as lite Stockfish's analysis of the position after `moves`. */
export const storeAnalysis = (controller: Controller, moves: readonly string[], value: Analysis) =>
  act(async () => {
    const args = { engine: 'stockfish', moves: moves.join(' ') } as const;
    controller.set(PositionAnalysis, args, { ...args, ...value });
  });
