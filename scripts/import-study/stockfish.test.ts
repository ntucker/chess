import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';

import { nodeStockfish } from './stockfish';

describe('the Node engine', () => {
  // The importer replaces an engine that stops (./stockfish.ts); the build used to start only once per process.
  it('starts again after one is stopped', () => {
    const output = execFileSync('npx', ['tsx', join(__dirname, 'fixtures/restartEngine.ts')], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expect(output.trim().split('\n')).toEqual(['engine 1: ready', 'engine 2: ready']);
  }, 60_000);

  // The opponent check reads every move a ranked search found back from its store.
  it('keeps every move of a search ranking several, and the moves it was given', () => {
    const output = execFileSync('npx', ['tsx', join(__dirname, 'fixtures/rankedCache.ts')], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expect(output.trim().split('\n')).toEqual([
      'lines: 3',
      'same: true',
      'line: e2e4',
      'final: true',
    ]);
  }, 60_000);

  // The finder's host searches on several engines with one store.
  it('shares one store across engines, searching a position asked for twice once', () => {
    const output = execFileSync('npx', ['tsx', join(__dirname, 'fixtures/enginePool.ts')], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expect(output.trim().split('\n')).toEqual(['rows: 4', 'same: true']);
  }, 60_000);
});

describe('nodeStockfish', () => {
  it('refuses an engine count that is no whole number of at least 1', async () => {
    for (const engines of [0, -1, 1.5, Number.NaN])
      await expect(nodeStockfish(undefined, engines)).rejects.toThrow('Not an engine count');
  });
});
