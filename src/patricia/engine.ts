import { createUciEngine, type SearchBudget } from '@/stockfish/engine';

/**
 * Patricia's search: its five best moves, for the opponent's reply to pick
 * from (`patriciaReply`), and 500,000 positions, about depth 12: 2.3 s in a
 * desktop browser. Patricia can't answer `isready` until a search ends
 * (scripts/build-patricia.mjs), so its searches stay this short, keeping
 * each depth well inside the engine's time to answer (engine.ts) on a phone.
 */
export const PATRICIA_SEARCH: SearchBudget = { ranks: 5, nodes: 500_000 };

/**
 * Patricia (https://github.com/Adam-Kulju/Patricia), an aggressive engine
 * whose network was trained toward attacking, sacrificing positions: the
 * Patricia opponents. PatriciaHost runs it.
 */
export const patricia = createUciEngine('Patricia', PATRICIA_SEARCH);
