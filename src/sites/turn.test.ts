import { describe, expect, it } from '@jest/globals';

import { inTurn } from './turn';

describe('inTurn', () => {
  it('runs work of one name one at a time, in order, also after one that fails', async () => {
    const log: string[] = [];
    const work =
      (name: string, fails = false) =>
      async () => {
        log.push(`${name} starts`);
        await Promise.resolve();
        log.push(`${name} ends`);
        if (fails) throw new Error(name);
        return name;
      };
    const first = inTurn('games', work('first', true));
    const second = inTurn('games', work('second'));
    await expect(first).rejects.toThrow('first');
    await expect(second).resolves.toBe('second');
    expect(log).toEqual(['first starts', 'first ends', 'second starts', 'second ends']);
  });

  it("doesn't hold up work of another name", async () => {
    let done = () => {};
    const slow = inTurn('slow', () => new Promise<void>((resolve) => (done = resolve)));
    await expect(inTurn('quick', async () => 'quick')).resolves.toBe('quick');
    done();
    await slow;
  });
});
