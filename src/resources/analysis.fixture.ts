// For tests only: analyses stored as if Stockfish had answered.
import type { Controller } from '@data-client/react';
import { act } from 'react';

import { PositionAnalysis } from './analysis';

/** Stores `value` in `controller` as lite Stockfish's analysis of the position after `moves`. */
export const storeAnalysis = (controller: Controller, moves: readonly string[], value: object) =>
  act(async () => {
    const args = { engine: 'stockfish', moves: moves.join(' ') } as const;
    controller.set(PositionAnalysis, args, { ...args, ...value });
  });
