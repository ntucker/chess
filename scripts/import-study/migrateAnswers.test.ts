import { describe, expect, it } from '@jest/globals';
import { existsSync, readdirSync } from 'node:fs';

import { APP_SEARCH } from '@/stockfish/engine';

import { storeDir } from './answerStore';
import { legacyAnswer } from './migrateAnswers';
import { EXPLORER_SETTINGS } from './popularity';
import { CHECK_SEARCH, searchSettings, SKETCH_SETTINGS } from './stockfish';

const AT = '2026-12-01T00:00:00.000Z';
/** How the migration moves `row` of a legacy file named `file`. */
const moved = (file: string, row: unknown) => legacyAnswer(file)!(row as never, AT);

describe('legacyAnswer', () => {
  it("keeps a lichess answer's date and total, and leaves out one without its total", () => {
    for (const file of ['caro-kann-explorer.jsonl', 'caro-kann-opportunities-explorer.jsonl']) {
      expect(moved(file, ['1400 fen', { e2e4: 3 }, '2026-11-20', 4])).toEqual({
        kind: 'explorer',
        settings: 'blitz-rapid-classical',
        key: '1400 fen',
        at: '2026-11-20',
        value: { counts: { e2e4: 3 }, total: 4 },
      });
      expect(moved(file, ['1400 fen', { e2e4: 3 }, '2026-11-20'])).toBeUndefined();
    }
  });

  it('files a search by its budget, stamped with when its file was committed', () => {
    const row = { key: 'fen', search: '3x2000000', evaluation: { score: 0.5, pawns: 0 } };
    for (const file of ['italian-traps.jsonl', 'italian-opportunities-full.jsonl'])
      expect(moved(file, row)).toEqual({
        kind: 'search',
        settings: expect.stringMatching(/^stockfish-.*-3x2000000$/),
        key: 'fen',
        at: AT,
        value: { evaluation: { score: 0.5, pawns: 0 } },
      });
    expect(moved('italian-stockfish.jsonl', { ...row, search: '1x100000' })?.settings).toMatch(
      /-1x100000$/,
    );
  });

  it('keys a sketch by its ranks, and says it is final where an old row stopped short', () => {
    const lines = [{ uci: 'e2e4', evaluation: { score: 0.5, pawns: 0 } }];
    const sketch = (row: object) => moved('italian-opportunities-sketch.jsonl', row);
    expect(sketch({ key: 'fen', lines, depth: 5 })).toMatchObject({
      kind: 'sketch',
      key: 'fen',
      value: { lines, depth: 5, final: true },
    });
    expect(sketch({ key: 'fen', lines, depth: 12, ranks: 5 })).toMatchObject({
      key: 'fen x5',
      value: { depth: 12, final: false },
    });
    expect(sketch({ key: 'fen', lines, depth: 12, final: true })?.value).toMatchObject({
      final: true,
    });
  });

  it('leaves the model answers files alone', () => {
    for (const file of ['italian.jsonl', 'italian-explain.jsonl', 'opponent-x-picks.jsonl'])
      expect(legacyAnswer(file)).toBeUndefined();
  });
});

describe('the committed stores', () => {
  // A Stockfish upgrade or new speeds start a new store: rerun the imports and commit it, or undo the change.
  it('hold every store an import reads', () => {
    const dirs = [
      storeDir('explorer', EXPLORER_SETTINGS),
      storeDir('search', searchSettings(CHECK_SEARCH)),
      storeDir('search', searchSettings(APP_SEARCH)),
      storeDir('sketch', SKETCH_SETTINGS),
    ];
    const answered = (dir: string) =>
      existsSync(dir) && readdirSync(dir).some((file) => file.endsWith('.jsonl'));
    expect(dirs.filter((dir) => !answered(dir))).toEqual([]);
  });
});
