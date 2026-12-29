// Builds the WebAssembly that runs Maia and tunes it, and the scripts of the
// Web Workers that do, into files that are committed:
//
//   yarn maia-workers            after a change to anything the workers import
//   yarn maia-workers --wasm     after a change to scripts/maia/ too
//                                (needs clang and wasm-ld on PATH, version CLANG)
//   yarn maia-workers --check    fails while one of them is older than its source
//                                (tune.test.ts)
//
// - scripts/maia/network.c becomes src/maia/network.wasm, and gradient.c,
//   which includes it, src/maia/tuning/gradient.wasm.
// - A worker, with all it imports, its WebAssembly too, becomes one script in
//   assets/maia/, since Android's web view has to be sent it as text
//   (scriptWorker.ts); .txt, so that Metro ships it as an asset.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

/** The release the committed WebAssembly came from. */
const CLANG = '18.1';
const NETWORK = {
  from: 'scripts/maia/network.c',
  includes: [],
  to: 'src/maia/network.wasm',
  exports: ['forward', 'weightsAt', 'weightCount', 'planesAt', 'topAt', 'headAt', 'scoresAt'],
};
const GRADIENT = {
  from: 'scripts/maia/gradient.c',
  includes: ['scripts/maia/network.c'],
  to: 'src/maia/tuning/gradient.wasm',
  exports: ['learn', 'weightsAt', 'gradientAt', 'weightCount', 'planesAt', 'slotsAt'],
};

const FLAGS = [
  '--target=wasm32',
  '-O3',
  '-msimd128',
  '-ffast-math',
  '-nostdlib',
  '-Wall',
  '-Wl,--no-entry',
];

const root = fileURLToPath(new URL('../', import.meta.url));

/** A hash of what `buildWasm` builds from, which the built file keeps in a section of this name. */
const SOURCE = 'source';
function sourceHash({ from, includes, exports }) {
  const hash = createHash('sha256').update(JSON.stringify([CLANG, FLAGS, exports]));
  for (const file of [from, ...includes]) hash.update(readFileSync(root + file));
  return hash.digest();
}

function buildWasm(target) {
  const { from, to, exports } = target;
  const version = execFileSync('clang', ['--version'], { encoding: 'utf8' });
  if (!version.includes(` ${CLANG}.`))
    throw new Error(`Needs clang ${CLANG}; clang says: ${version.split('\n')[0]}`);
  execFileSync(
    'clang',
    [...FLAGS, ...exports.map((name) => `-Wl,--export=${name}`), ...['-o', to, from]],
    { cwd: root, stdio: 'inherit' },
  );
  // A custom section: its kind (0), its length, its name's length, its name, its bytes.
  const hash = sourceHash(target);
  const name = Buffer.from(SOURCE);
  const length = 1 + name.length + hash.length;
  appendFileSync(root + to, Buffer.from([0, length, name.length, ...name, ...hash]));
}

function checkWasm(target) {
  const module = new WebAssembly.Module(readFileSync(root + target.to));
  const [built] = WebAssembly.Module.customSections(module, SOURCE);
  if (!built || !sourceHash(target).equals(Buffer.from(built)))
    throw new Error(`${target.to} is older than its source: run \`yarn maia-workers --wasm\``);
}

const WORKERS = [
  { from: 'src/maia/maia.worker.ts', to: 'assets/maia/maia.worker.js.txt' },
  { from: 'src/maia/tuning/tuner.worker.ts', to: 'assets/maia/tuner.js.txt' },
];

/** A worker with all it imports, as one script. */
async function pack({ from }) {
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: [from],
    bundle: true,
    minify: true,
    write: false,
    target: 'es2022',
    loader: { '.wasm': 'binary' },
    tsconfig: 'tsconfig.json',
  });
  return outputFiles[0].text;
}

if (process.argv.includes('--check')) {
  [NETWORK, GRADIENT].forEach(checkWasm);
  for (const worker of WORKERS) {
    if (readFileSync(root + worker.to, 'utf8') !== (await pack(worker)))
      throw new Error(`${worker.to} is older than its source: run \`yarn maia-workers\``);
  }
} else {
  if (process.argv.includes('--wasm')) [NETWORK, GRADIENT].forEach(buildWasm);
  for (const worker of WORKERS) writeFileSync(root + worker.to, await pack(worker));
}
