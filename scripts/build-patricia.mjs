// Builds Patricia (https://github.com/Adam-Kulju/Patricia), an aggressive
// chess engine, for WebAssembly into assets/patricia, committed:
//
//   yarn patricia   (needs Emscripten's em++ on PATH, version EMSCRIPTEN)
//
// Patricia isn't published as a package, so this builds a pinned commit
// with scripts/patricia/browser.patch, which makes it run in a Web Worker
// without threads: its networks are embedded with #embed (Emscripten can't
// run its incbin assembly), each search runs to its limit on the one thread
// before the next command is read, and the UCI loop awaits commands the
// page posts (scripts/patricia/pre.js) instead of reading stdin. So it can't
// answer `isready` or `stop` mid-search; its budget keeps searches short
// (src/patricia/engine.ts). It runs like Stockfish lite: in a Web Worker on
// the web, and inside the hidden web view on Android (src/stockfish).
//
// Patricia is MIT licensed; its license ships beside it. The loader is
// written with a .txt extension so that Metro ships it as an asset instead
// of bundling it into the app's own JavaScript.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Patricia 5.1, 2026-11-11. */
const COMMIT = '8a19babe82a4ff6f701121e5e688ee89c164bcb4';
/** The Emscripten release the committed build came from. */
const EMSCRIPTEN = '7.0.1';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const outDir = here('../assets/patricia/');
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: 'inherit' });

const version = execFileSync('em++', ['--version'], { encoding: 'utf8' });
if (!version.includes(` ${EMSCRIPTEN} `))
  throw new Error(`Needs Emscripten ${EMSCRIPTEN}; em++ says: ${version.split('\n')[0]}`);

const work = mkdtempSync(join(tmpdir(), 'patricia-'));
try {
  run('git', ['init', '-q'], work);
  run(
    'git',
    ['fetch', '-q', '--depth', '1', 'https://github.com/Adam-Kulju/Patricia', COMMIT],
    work,
  );
  run('git', ['checkout', '-q', 'FETCH_HEAD'], work);
  run('git', ['apply', here('./patricia/browser.patch')], work);
  mkdirSync(outDir, { recursive: true });
  run(
    'em++',
    [
      'src/patricia.cpp',
      'src/fathom/src/tbprobe.c',
      ...['-O3', '-std=c++20', '-ffast-math', '-Wno-c23-extensions'],
      // The UCI loop awaits the page's commands.
      '-sASYNCIFY',
      // The search recurses deep with large frames; Emscripten's 64 KB default overflows.
      '-sSTACK_SIZE=8MB',
      '-sENVIRONMENT=worker',
      '-sALLOW_MEMORY_GROWTH',
      '-sINITIAL_MEMORY=64MB',
      '-sDEFAULT_LIBRARY_FUNCS_TO_INCLUDE=$stringToNewUTF8',
      ...['--pre-js', here('./patricia/pre.js')],
      ...['-o', join(work, 'patricia.js')],
    ],
    join(work, 'engine'),
  );
  copyFileSync(join(work, 'patricia.js'), join(outDir, 'patricia.js.txt'));
  copyFileSync(join(work, 'patricia.wasm'), join(outDir, 'patricia.wasm'));
  copyFileSync(join(work, 'LICENSE'), join(outDir, 'LICENSE'));
  console.log(`Built Patricia ${COMMIT.slice(0, 8)} into ${outDir}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
