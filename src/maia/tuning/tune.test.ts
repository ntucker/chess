/// <reference types="node" />
import { beforeAll, describe, expect, it } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { uciLine } from '@/lesson/lesson.fixture';

import { prepareInput, readPosition, slotsPlayedFirst } from '../maia';
import { layWeights, networkFileBytes, readNetworkFile, startNetwork } from '../network';
import { type GradientNetwork, startGradient } from './gradient';
import { tune, type Tuning } from './tune';

const ROOT = join(__dirname, '../../..');
const NETWORK = new WebAssembly.Module(readFileSync(join(ROOT, 'src/maia/network.wasm')));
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
    layWeights(readNetworkFile(MAIA), network.weights);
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
      const learned = network.learn(planes, slotsPlayedFirst(pos, played));
      expect(learned).toBeCloseTo(expected[played], 4);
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
  const tuneOn = (maia: Uint8Array, games: Tuning['games'], onProgress = (_: number) => {}) =>
    tune(network, maia, { games }, onProgress);

  it('learns what one side plays, tells how far it is, and gives a file the app reads', () => {
    // Someone who starts with 1.g4, against whom people play 1...d5.
    const games = Array.from({ length: 128 }, () => ({
      side: 'white' as const,
      moves: uciLine('g4', 'd5', 'g5'),
    }));
    const progress: number[] = [];
    const tuned = tuneOn(MAIA, games, (done) => progress.push(done));
    expect(progress).toEqual([0.25, 0.5, 0.75, 1]);
    const before = sharesOf(MAIA, []);
    const after = sharesOf(tuned, []);
    expect(before.g2g4).toBeLessThan(0.02);
    expect(after.g2g4).toBeGreaterThan(3 * before.g2g4);
  }, 60_000);

  it('goes only part of the way to what it learned', () => {
    const before = new Float32Array(network.weights.length);
    layWeights(readNetworkFile(MAIA), before);
    tuneOn(MAIA, [{ side: 'white', moves: uciLine('g4') }]);
    const furthest = network.weights.reduce(
      (most, weight, i) => Math.max(most, Math.abs(weight - before[i])),
      0,
    );
    // Adam's first step moves a weight by its rate, which for the only step is that of halfway through.
    const halfway = (1 + Math.cos((Math.PI * 0.4) / 0.9)) / 2;
    expect(furthest / (2e-4 * halfway)).toBeCloseTo(0.8, 2);
  }, 60_000);

  it('drops the part that judges positions, which only 1900 has', () => {
    const maia = readFileSync(join(ROOT, 'assets/maia/maia-1900.bin'));
    expect(readNetworkFile(maia).hasValue).toBe(true);
    const tuned = readNetworkFile(tuneOn(maia, [{ side: 'white', moves: uciLine('g4') }]));
    expect(tuned.hasValue).toBe(false);
  }, 60_000);

  it('ships as last built from its source (else run `yarn maia-workers --wasm`)', () => {
    execFileSync(process.execPath, ['scripts/build-maia-workers.mjs', '--check'], { cwd: ROOT });
  });
});
