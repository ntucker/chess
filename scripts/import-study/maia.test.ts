import { describe, expect, it } from '@jest/globals';

import type { MaiaRating } from '@/maia/ratings';
import { maiaReplies } from '@/opportunity/walk';

import { maiaThreads, nodeMaiaShares } from './maia';

describe('nodeMaiaShares', () => {
  const shares = nodeMaiaShares(1500);

  it("gives every legal reply a share, adding up to 1, as the finder's replies", () => {
    const after = shares(['e2e4']);
    expect(Object.keys(after)).toHaveLength(20);
    expect(Object.values(after).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 5);
    // 1...e5 and 1...c5 are among the most played replies to 1.e4 at any rating.
    expect(after.e7e5).toBeGreaterThan(0.1);
    expect(after.c7c5).toBeGreaterThan(0.1);
    expect(maiaReplies(after, 1500)).toEqual({ shares: after, mistakesMade: 0.75, thin: false });
  });

  it("keys a castle as lesson lines write it, the king's two-square move", () => {
    // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5: White may castle.
    const after = shares(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5']);
    expect(after.e1g1).toBeGreaterThan(0);
    expect(after).not.toHaveProperty('e1h1');
  });
});

describe('maiaThreads', () => {
  it('gives the shares this thread works out, each line once', async () => {
    const threads = maiaThreads(2);
    try {
      const lines = [['e2e4'], ['d2d4', 'd7d5'], ['e2e4']];
      const first = threads.shares(1500, lines[0]);
      const answers = await Promise.all(lines.map((line) => threads.shares(1500, line)));
      expect(answers).toEqual(lines.map(nodeMaiaShares(1500)));
      expect(threads.shares(1500, ['e2e4'])).toBe(first);
    } finally {
      threads.stop();
    }
  });

  it('fails every request after a thread fails, rather than leaving them waiting', async () => {
    const threads = maiaThreads(1);
    try {
      // No such network: the thread fails reading it.
      await expect(threads.shares(1 as MaiaRating, ['e2e4'])).rejects.toThrow(/ENOENT/);
      // 1500's network is there, but the first failure fails every request after it.
      await expect(threads.shares(1500, ['d2d4'])).rejects.toThrow(/ENOENT/);
    } finally {
      threads.stop();
    }
  });

  it('fails the requests in hand and after when stopped, rather than leaving them waiting', async () => {
    const threads = maiaThreads(1);
    const inHand = threads.shares(1500, ['e2e4']);
    const waiting = threads.shares(1500, ['d2d4']);
    // Lets the first request reach its thread before stopping.
    await new Promise((resolve) => setImmediate(resolve));
    threads.stop();
    await expect(inHand).rejects.toThrow('Maia was stopped');
    await expect(waiting).rejects.toThrow('Maia was stopped');
    await expect(threads.shares(1500, ['c2c4'])).rejects.toThrow('Maia was stopped');
  });
});
