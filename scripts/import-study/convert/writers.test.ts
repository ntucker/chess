import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { claudeJson } from './claude';
import { codexJson } from './codex';
import { askWriters, IDEA_WRITERS } from './writers';

jest.mock('./claude');
jest.mock('./codex');
const codex = jest.mocked(codexJson);
const claude = jest.mocked(claudeJson);

const [first, backup] = IDEA_WRITERS;
const read = (output: unknown) => (output as { comments?: string[] }).comments ?? [];
const ask = () => askWriters(IDEA_WRITERS, 'system', 'message', {}, read, () => {});

describe('askWriters', () => {
  beforeEach(async () => {
    codex.mockResolvedValue({ output: { comments: ['codex'] }, cost: 0 });
    claude.mockResolvedValue({ output: { comments: ['claude'] }, cost: 1 });
    // An answer clears the failures an earlier test left.
    await ask();
    codex.mockClear();
  });

  it('asks the next writer when a reply answers nothing', async () => {
    codex.mockResolvedValue({ output: { notes: [] }, cost: 0 });
    expect(await ask()).toEqual({ answers: ['claude'], model: backup.model, cost: 1 });
  });

  it('throws when the last writer fails too', async () => {
    codex.mockRejectedValue(new Error('limit'));
    claude.mockRejectedValue(new Error('signed out'));
    await expect(ask()).rejects.toThrow('signed out');
  });

  it('asks a writer no more after three failures in a row', async () => {
    codex.mockRejectedValueOnce(new Error('timeout'));
    codex.mockRejectedValueOnce(new Error('timeout'));
    await ask();
    await ask();
    expect((await ask()).model).toBe(first.model);

    codex.mockRejectedValue(new Error('limit'));
    for (let i = 0; i < 5; i++) expect((await ask()).model).toBe(backup.model);
    expect(codex).toHaveBeenCalledTimes(3 + 3);
  });
});
