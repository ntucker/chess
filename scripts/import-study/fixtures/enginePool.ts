// Run by stockfish.test.ts in its own Node process, as the importer runs the engine.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { INITIAL_FEN } from 'chessops/fen';

import { walkTo } from '@/opportunity/walk';

import { nodeStockfish } from '../stockfish';

/** Four positions, the first asked for twice, on two engines and on one: the same answers, one row each. */
async function main() {
  const search = { ranks: 1, nodes: 20_000 };
  const lines = [['e2e4'], ['d2d4'], ['g1f3'], ['c2c4'], ['e2e4']];
  const evaluated = async (engines: number) => {
    const file = join(mkdtempSync(join(tmpdir(), 'pool-')), 'stockfish.jsonl');
    const stockfish = await nodeStockfish(file, search, engines);
    const answers = await Promise.all(
      lines.map((line) => stockfish.evaluate(line, walkTo(INITIAL_FEN, line)!.key)),
    );
    stockfish.stop();
    return { answers, rows: readFileSync(file, 'utf8').trim().split('\n').length };
  };
  const pooled = await evaluated(2);
  const single = await evaluated(1);
  console.log(`rows: ${pooled.rows}`);
  console.log(`same: ${JSON.stringify(pooled.answers) === JSON.stringify(single.answers)}`);
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
