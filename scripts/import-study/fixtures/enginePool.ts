// Run by stockfish.test.ts in its own Node process, as the importer runs the engine.
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { INITIAL_FEN } from 'chessops/fen';

import { walkTo } from '@/opportunity/walk';

import { readLines } from '../jsonLines';
import { nodeStockfish } from '../stockfish';

/** Four positions, the first asked for twice, on two engines and on one: the same answers, one row each. */
async function main() {
  const search = { ranks: 1, nodes: 20_000 };
  const lines = [['e2e4'], ['d2d4'], ['g1f3'], ['c2c4'], ['e2e4']];
  const evaluated = async (engines: number) => {
    const root = mkdtempSync(join(tmpdir(), 'pool-'));
    const stockfish = await nodeStockfish(search, engines, root);
    const answers = await Promise.all(
      lines.map((line) => stockfish.evaluate(line, walkTo(INITIAL_FEN, line)!.key)),
    );
    stockfish.stop();
    const rows = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .flatMap((entry) => readLines(join(entry.parentPath, entry.name)));
    return { answers, rows: rows.length };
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
