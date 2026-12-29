// Builds the script that tunes Maia to one player's games in a Web Worker
// (src/maia/tuning), into files that are committed:
//
//   yarn tuner             after a change to anything the worker imports
//   yarn tuner --wasm      after a change to scripts/tuner/gradient.c too
//                          (needs clang and wasm-ld on PATH, version CLANG)
//   yarn tuner --check     fails while the script below is older than its source
//                          (tune.test.ts)
//
// - scripts/tuner/gradient.c becomes src/maia/tuning/gradient.wasm.
// - src/maia/tuning/tuner.worker.ts, with all it imports and the WebAssembly,
//   becomes assets/maia/tuner.js.txt. One script, since Android's web view has
//   to be sent it as text (startTuner.ts); .txt, so that Metro ships it as an
//   asset.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

/** The release the committed WebAssembly came from. */
const CLANG = '18.1';
const EXPORTS = ['learn', 'weightsAt', 'gradientAt', 'weightCount', 'planesAt', 'slotsAt'];

const root = fileURLToPath(new URL('../', import.meta.url));

function buildWasm() {
  const version = execFileSync('clang', ['--version'], { encoding: 'utf8' });
  if (!version.includes(` ${CLANG}.`))
    throw new Error(`Needs clang ${CLANG}; clang says: ${version.split('\n')[0]}`);
  execFileSync(
    'clang',
    [
      ...['--target=wasm32', '-O3', '-msimd128', '-ffast-math', '-nostdlib', '-Wall'],
      '-Wl,--no-entry',
      ...EXPORTS.map((name) => `-Wl,--export=${name}`),
      ...['-o', 'src/maia/tuning/gradient.wasm', 'scripts/tuner/gradient.c'],
    ],
    { cwd: root, stdio: 'inherit' },
  );
}

/** The worker with all it imports, as one script. */
async function pack() {
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: ['src/maia/tuning/tuner.worker.ts'],
    bundle: true,
    minify: true,
    write: false,
    target: 'es2022',
    loader: { '.wasm': 'binary' },
    tsconfig: 'tsconfig.json',
  });
  return outputFiles[0].text;
}

const packed = new URL('../assets/maia/tuner.js.txt', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(packed, 'utf8') !== (await pack()))
    throw new Error('assets/maia/tuner.js.txt is older than its source: run `yarn tuner`');
} else {
  if (process.argv.includes('--wasm')) buildWasm();
  writeFileSync(packed, await pack());
}
