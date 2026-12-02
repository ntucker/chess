import { PATRICIA_STEPS } from '@/opponent/opponent';
import { createUciEngine } from '@/engine/uciEngine';

/**
 * Patricia (https://github.com/Adam-Kulju/Patricia), an aggressive engine
 * whose network was trained toward attacking, sacrificing positions: the
 * Patricia opponents. PatriciaHost runs it. Each step sets its own node
 * limit (`PATRICIA_STEPS`); the default is full strength's, 500,000 positions,
 * about depth 12: 2.3 s in a desktop browser. Patricia reads no command
 * until a search ends (scripts/build-patricia.mjs): a newer position waits
 * for it, so its searches stay this short.
 */
export const patricia = createUciEngine(
  'Patricia',
  { ranks: 1, nodes: PATRICIA_STEPS['patricia-full'].nodes },
  { answersMidSearch: false },
);
