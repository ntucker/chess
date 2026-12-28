import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { claudeJson } from './claude';
import { codexJson } from './codex';
import { askWriters, IDEA_WRITERS } from './writers';

jest.mock('./claude');
jest.mock('./codex');
const codex = jest.mocked(codexJson);
const claude = jest.mocked(claudeJson);

const [first, backup] = IDEA_WRITERS;
const [a, b] = [{ id: 'a' }, { id: 'b' }];
/** A reply that answers `items`. */
const reply = (...items: { id: string }[]) => ({ output: items, cost: 0 });
const request = { system: '', schema: {}, read: (output: unknown) => output as { id: string }[] };
/** Who answered which items. */
const ask = async () =>
  (await askWriters(IDEA_WRITERS, [a, b], request, () => {})).map(({ writer, answers }) => [
    writer.model,
    ...answers.map(({ id }) => id),
  ]);

describe('askWriters', () => {
  beforeEach(async () => {
    codex.mockResolvedValue(reply(a, b));
    claude.mockImplementation(async (_model, _system, message) => reply(...JSON.parse(message)));
    // An answer clears the failures an earlier test left.
    await ask();
    codex.mockClear();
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
});
