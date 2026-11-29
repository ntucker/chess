import { PATRICIA_STEPS } from '@/opponent/opponent';
import { createUciEngine } from '@/stockfish/engine';

/**
 * Patricia (https://github.com/Adam-Kulju/Patricia), an aggressive engine
 * whose network was trained toward attacking, sacrificing positions: the
 * Patricia opponents. PatriciaHost runs it. Each step sets its own node
 * limit (`PATRICIA_STEPS`); the default is full strength's, 500,000 positions,
 * about depth 12: 2.3 s in a desktop browser. Patricia can't answer
 * `isready` until a search ends (scripts/build-patricia.mjs), so its
 * searches stay this short, keeping each depth well inside the engine's
 * time to answer (engine.ts) on a phone.
 */
export const patricia = createUciEngine('Patricia', {
  ranks: 1,
  nodes: PATRICIA_STEPS['patricia-full'].nodes,
});
