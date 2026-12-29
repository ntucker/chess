import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { AiWriter } from '@/lesson/lesson';

import { claudeJson } from './claude';
import { codexJson } from './codex';
import type { ModelOutput } from './command';
import { askWriters, IDEA_WRITERS } from './writers';

jest.mock('./claude');
jest.mock('./codex');
const codex = jest.mocked(codexJson);
const claude = jest.mocked(claudeJson);

/** Copies made for each test, so none carries another's failures. */
let writers: AiWriter[];
const [first, backup] = IDEA_WRITERS;
const [a, b] = [{ id: 'a' }, { id: 'b' }];
/** A reply that answers `items`. */
const reply = (...items: { id: string }[]) => ({ output: items, cost: 0 });
const request = { system: '', schema: {}, read: (output: unknown) => output as { id: string }[] };
/** Who answered which items. */
const ask = async () =>
  (await askWriters(writers, [a, b], request, () => {})).map(({ writer, answers }) => [
    writer.model,
    ...answers.map(({ id }) => id),
  ]);

describe('askWriters', () => {
  beforeEach(() => {
    writers = IDEA_WRITERS.map((writer) => ({ ...writer }));
    codex.mockReset().mockResolvedValue(reply(a, b));
    claude
      .mockReset()
      .mockImplementation(async (_model, _system, message) => reply(...JSON.parse(message)));
  });

  it('asks the next writer about what a reply leaves unanswered', async () => {
    codex.mockResolvedValue(reply(b, { id: 'miscopied' }));
    expect(await ask()).toEqual([
      [first.model, 'b'],
      [backup.model, 'a'],
    ]);
  });

  it('throws when no writer answers', async () => {
    codex.mockResolvedValue(reply());
    claude.mockRejectedValue(new Error('signed out'));
    await expect(ask()).rejects.toThrow('signed out');
  });

  it('asks a writer no more after three failures in a row', async () => {
    codex.mockRejectedValueOnce(new Error('timeout'));
    codex.mockRejectedValueOnce(new Error('timeout'));
    await ask();
    await ask();
    expect(await ask()).toEqual([[first.model, 'a', 'b']]);

    codex.mockClear();
    codex.mockRejectedValue(new Error('limit'));
    for (let i = 0; i < 5; i++) expect(await ask()).toEqual([[backup.model, 'a', 'b']]);
    expect(codex).toHaveBeenCalledTimes(3);
  });

  it('counts the failures of requests that run side by side', async () => {
    codex.mockRejectedValue(new Error('limit'));
    await Promise.all([ask(), ask(), ask(), ask()]);
    await ask();
    expect(codex).toHaveBeenCalledTimes(4);
  });

  it('starts over from an answer that comes between failures side by side', async () => {
    const replies = Array.from({ length: 4 }, () => Promise.withResolvers<ModelOutput>());
    for (const { promise } of replies) codex.mockReturnValueOnce(promise);
    const asks = replies.map(() => ask());
    for (const [i, { resolve, reject }] of replies.entries()) {
      if (i === 2) resolve(reply(a, b));
      else reject(new Error('timeout'));
      await asks[i];
    }
    expect(await ask()).toEqual([[first.model, 'a', 'b']]);
  });
});
