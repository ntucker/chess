// Prepended to Patricia's Emscripten loader (scripts/build-patricia.mjs).
// Runs Patricia in a Web Worker as src/stockfish/worker.ts starts engines:
// each message the page posts is one UCI command, each line Patricia prints
// is posted back, and the worker's own address carries the WebAssembly's
// address after '#'. Patricia's patched UCI loop awaits `nextCommand`.
/* global Module */
const commands = [];
let waiting;
Module.nextCommand = () =>
  commands.length
    ? Promise.resolve(commands.shift())
    : new Promise((resolve) => (waiting = resolve));
self.onmessage = ({ data }) => {
  const command = String(data);
  if (!waiting) return commands.push(command);
  const resolve = waiting;
  waiting = undefined;
  resolve(command);
};
Module.print = (line) => postMessage(line);
Module.printErr = (line) => postMessage(`info string ${line}`);
Module.locateFile = () => decodeURIComponent(self.location.hash.slice(1));
// Patricia runs its commands inside Asyncify's promise callbacks, where a
// crash becomes an unhandled rejection the page never hears of. Thrown again
// outside them, it reaches the worker's `onerror`, so the host restarts it
// at once instead of waiting out the watchdog.
const crash = (reason) =>
  setTimeout(() => {
    if (reason instanceof Error) throw reason;
    throw new Error(reason === undefined ? 'Patricia stopped' : `Patricia stopped: ${reason}`);
  });
Module.onAbort = crash;
self.addEventListener('unhandledrejection', ({ reason }) => crash(reason));
