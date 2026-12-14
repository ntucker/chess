// The engine the app ships, run in Node: for tests and the lesson importer's
// engine check (scripts/import-study). Metro bundles only what the app
// imports, so this never ships.
import { Worker } from 'node:worker_threads';

/** The `stockfish` package's Node build of the engine the app ships. */
export interface NodeEngine {
  listener?: (line: string) => void;
  processCommand(command: string): void;
  terminate?(): void;
}

/**
 * Each engine's own thread: it loads the build and passes lines both ways.
 * The build runs a search on the thread that loaded it, so engines loaded
 * on Node's main thread take turns, and hold up its timers while they search.
 */
const ENGINE_THREAD = `
const { parentPort, workerData } = require('node:worker_threads');
Promise.resolve(require(workerData.path)()).then((engine) => {
  engine.listener = (line) => parentPort.postMessage(line);
  parentPort.on('message', (command) => engine.processCommand(command));
  parentPort.postMessage(null);
});
`;

/** The loader of the engine the app judges positions with: Stockfish lite. */
const LITE_LOADER = 'stockfish-19-lite-single.js';

/**
 * The build `startNodeEngine` runs from `loader`, as `stockfish-19.0.1-lite-single`:
 * the package's version and the loader's build.
 */
export const engineBuild = (loader = LITE_LOADER) =>
  `stockfish-${(require('stockfish/package.json') as { version: string }).version}-${loader.replace(/^stockfish-\d+-|\.js$/g, '')}`;

/**
 * Starts the Node build of the same single-threaded WebAssembly the app runs,
 * from the package's `loader` (lite's, or full Stockfish's: `FULL_LOADER`),
 * on a thread of its own, as the app runs it in a Web Worker: engines search
 * side by side, one per core.
 */
export function startNodeEngine(loader = LITE_LOADER): Promise<NodeEngine> {
  const thread = new Worker(ENGINE_THREAD, {
    eval: true,
    workerData: { path: require.resolve(`stockfish/bin/${loader}`) },
  });
  return new Promise((resolve, reject) => {
    const engine: NodeEngine = {
      processCommand: (command) => thread.postMessage(command),
      terminate: () => void thread.terminate(),
    };
    // The thread says it has started with null, then sends the engine's lines.
    thread.on('message', (line: string | null) =>
      line === null ? resolve(engine) : engine.listener?.(line),
    );
    // Each fails the start; once started, a thread that fails or ends falls
    // silent, as a crashed engine does, for its watcher to replace.
    thread.on('error', reject);
    thread.on('exit', (code) => reject(new Error(`Engine thread ended (${code}) before starting`)));
  });
}

/** Connects `engine` with `UciEngine.attach`'s `send`. */
export const sendTo = (engine: NodeEngine) => (command: string) => engine.processCommand(command);
