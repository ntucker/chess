// A stand-in for `@/stockfish/engine` whose lite Stockfish never answers, for
// hook tests that store analyses themselves. Each test passes it to
// `jest.mock` through `jest.requireActual`, and reads and clears `searched`.
// It imports nothing of the app's, so loading it from inside the mock's
// factory loads no module that reads the engine. Metro bundles only what the
// app imports, so this never ships.

/** Every position the silent Stockfish was asked to search, by the moves before it. */
export const searched: string[] = [];

export const silentStockfish = {
  liteStockfish: {
    watch: (line: readonly string[]) => {
      searched.push(line.join(' '));
      return () => {};
    },
  },
};
