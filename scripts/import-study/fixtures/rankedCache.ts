// Run by stockfish.test.ts in its own Node process, as the importer runs the engine.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Chess } from 'chessops/chess';
import { parseUci } from 'chessops/util';

import { positionKey } from '@/game/replay';

import { openAnswerStore, storeDir } from '../answerStore';
import { nodeStockfish, type SearchAnswer, searchSettings } from '../stockfish';

async function main() {
  const root = mkdtempSync(join(tmpdir(), 'ranked-'));
  const search = { ranks: 3, nodes: 20_000 };
  const pos = Chess.default();
  pos.play(parseUci('e2e4')!);
  const key = positionKey(pos);
  const stockfish = await nodeStockfish(search, 1, root);
  const searched = await stockfish.evaluate(['e2e4'], key);
  const again = await stockfish.evaluate(['e2e4'], key);
  stockfish.stop();
  // Read afresh from its files, as the next run reads it.
  const stored = openAnswerStore<SearchAnswer>(
    storeDir('search', searchSettings(search), root),
    'first',
  ).get(key)?.value;
  const lines = stored && 'lines' in stored ? stored.lines : [];
  console.log(`lines: ${lines.length}`);
  console.log(`same: ${JSON.stringify(lines) === JSON.stringify(searched.lines)}`);
  console.log(`line: ${stored?.line}`);
  console.log(`final: ${again.final}`);
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
