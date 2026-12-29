/// <reference types="node" />
import { beforeAll, describe, expect, it } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { uciLine } from '@/lesson/lesson.fixture';

import { prepareInput, readPosition, slotsPlayedFirst } from '../maia';
import { networkFileBytes, readNetworkFile, startNetwork } from '../network';
import { type GradientNetwork, startGradient } from './gradient';
import { tune } from './tune';

const ROOT = join(__dirname, '../../..');
const NETWORK = new WebAssembly.Module(readFileSync(join(ROOT, 'assets/maia/network.wasm')));
const MAIA = readFileSync(join(ROOT, 'assets/maia/maia-1500.bin'));

/** What the network in `file` expects after `line`. */
const sharesOf = (file: ArrayBuffer | Uint8Array, line: readonly string[]) =>
  readPosition(startNetwork(NETWORK, file), line).shares;

let network: GradientNetwork;
beforeAll(async () => {
  network = await startGradient(readFileSync(join(__dirname, 'gradient.wasm')));
});

describe('the gradient network', () => {
  it("finds moves as likely as the app's own network does", () => {
    const { tensors } = readNetworkFile(MAIA);
    network.weights.set(tensors.flatMap((tensor) => [...tensor]).slice(0, network.weights.length));
    const lines = [
      { line: [], played: 'g2g4' },
      { line: uciLine('e4', 'c6', 'd4', 'd5'), played: 'e4d5' },
      // Castling, which Maia names otherwise than the game does.
      { line: uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'), played: 'e1g1' },
      { line: uciLine('e4', 'c5', 'Nf3'), played: 'd7d6' },
    ];
    for (const { line, played } of lines) {
      const { pos, planes } = prepareInput(line);
      const expected = sharesOf(MAIA, line);
      const share = expected[played === 'e1g1' ? 'e1h1' : played] ?? expected[played];
      expect(network.learn(planes, slotsPlayedFirst(pos, played))).toBeCloseTo(share, 4);
    }
  });
});

it("writes a network's file as it read it", () => {
  expect(Buffer.from(networkFileBytes(readNetworkFile(MAIA))).equals(MAIA)).toBe(true);
});

it('refuses a file cut short between two of its tensors', () => {
  const { blocks, tensors } = readNetworkFile(MAIA);
  const cut = networkFileBytes({ hasValue: false, blocks, tensors: tensors.slice(0, 11) });
  expect(() => readNetworkFile(cut)).toThrow('Not a whole');
});

describe('tune', () => {
  it('learns what one side plays, tells how far it is, and gives a file the app reads', () => {
    // Someone who starts with 1.g4, against whom people play 1...d5.
    const games = Array.from({ length: 64 }, () => ({
      side: 'white' as const,
      moves: uciLine('g4', 'd5', 'g5'),
    }));
    const progress: number[] = [];
    const tuned = tune(network, MAIA, { games, passes: 2, rate: 2e-4 }, (done) =>
      progress.push(done),
    );
    expect(progress).toEqual([0.25, 0.5, 0.75, 1]);
    const before = sharesOf(MAIA, []);
    const after = sharesOf(tuned, []);
    expect(before.g2g4).toBeLessThan(0.02);
    expect(after.g2g4).toBeGreaterThan(3 * before.g2g4);
    // Without the part that judges positions, which only 1900's has.
    expect(readNetworkFile(tuned).hasValue).toBe(false);
  }, 60_000);

  it('ships as last built from its source (else run `yarn maia-workers --wasm`)', () => {
    execFileSync(process.execPath, ['scripts/build-maia-workers.mjs', '--check'], { cwd: ROOT });
  });
});
