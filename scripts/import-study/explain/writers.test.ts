import { expect, it, jest } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeJson } from '../convert/claude';
import { codexJson } from '../convert/codex';
import { MODELS } from '../convert/ask';
import { explainRunner } from '.';
import type { BookMove } from './items';

jest.mock('../convert/claude');
jest.mock('../convert/codex');

it('asks the next writer about a move whose note Codex placed elsewhere, not one it has no idea for', async () => {
  const note = (about: string) => ({ about, text: 'Your pawn holds d5.', ideas: [] });
  jest.mocked(codexJson).mockResolvedValue({
    output: {
      comments: [
        { id: 'good', notes: [note('move')] },
        { id: 'misplaced', notes: [note('before')] },
        { id: 'unsure', notes: [] },
      ],
    },
    cost: 0,
  });
  jest.mocked(claudeJson).mockResolvedValue({
    output: { comments: [{ id: 'misplaced', notes: [note('move')] }] },
    cost: 0,
  });
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const dir = mkdtempSync(join(tmpdir(), 'explain-'));
  try {
    const run = { learner: 'black' as const, cacheFile: join(dir, 'a.jsonl'), callModel: true };
    const moves = ['good', 'misplaced', 'unsure'].map((id) => ({ id, move: id }) as BookMove);
    const answers = await explainRunner(run).ask(MODELS.explain, moves);
    expect([...answers].map(([id, { model, notes }]) => [id, model, notes.length])).toEqual([
      ['good', 'gpt-6.3-astra', 1],
      ['unsure', 'gpt-6.3-astra', 0],
      ['misplaced', 'claude-opus-5-6', 1],
    ]);
    expect(JSON.parse(jest.mocked(claudeJson).mock.calls[0][2])).toEqual([
      { id: 'misplaced', move: 'misplaced' },
    ]);
  } finally {
    log.mockRestore();
    rmSync(dir, { recursive: true });
  }
});
