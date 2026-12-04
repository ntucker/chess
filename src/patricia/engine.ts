import { createUciEngine } from '@/engine/uciEngine';
import { PATRICIA_STEPS } from '@/opponent/opponent';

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

/**
 * The set-up finder's search for the punishing side's candidates at the
 * board (`Limits.patriciaMoves`): 1,000,000 positions, about 4.5 s in a
 * desktop browser. Native Patricia ranked London 5...Nc6 6.Qb3 in its top 5
 * only at this many, not at 500,000 or 250,000. It is longer than any
 * opponent step (`PATRICIA_STEPS`), and Patricia can't stop mid-search, but
 * it runs only once each time the learner asks the finder, so a Patricia
 * opponent's reply waits behind it at most once per ask.
 */
export const CANDIDATE_NODES = 1_000_000;
