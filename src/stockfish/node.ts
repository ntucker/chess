// The engine the app ships, run in Node: for tests and the lesson importer's
// engine check (scripts/import-study). Metro bundles only what the app
// imports, so this never ships.

/** The `stockfish` package's Node build of the engine the app ships. */
export interface NodeEngine {
  listener?: (line: string) => void;
  processCommand(command: string): void;
  terminate?(): void;
}

// Starting an engine sets the global fetch to null, and callers still need it.
// The last one seen set, so engines starting together don't keep each other's null.
let nodeFetch = globalThis.fetch;

/**
 * Starts the Node build of the same single-threaded WebAssembly the app runs,
 * from the package's `loader`: lite's, or full Stockfish's (`FULL_LOADER`).
 */
export async function startNodeEngine(loader = 'stockfish-19-lite-single.js'): Promise<NodeEngine> {
  const path = require.resolve(`stockfish/bin/${loader}`);
  // The build starts once per load: a second start from the cached module fails.
  delete require.cache[path];
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a CommonJS build with no types
  const start = require(path) as () => NodeEngine;
  if (globalThis.fetch) nodeFetch = globalThis.fetch;
  const engine = await start();
  globalThis.fetch = nodeFetch;
  return engine;
}

/**
 * Connects `engine` with `UciEngine.attach`'s `send`. The engine can't take a
 * command from inside its own output callback, so each one waits a tick, as
 * messages to a Web Worker do.
 */
export const sendTo = (engine: NodeEngine) => (command: string) =>
  setTimeout(() => engine.processCommand(command));
