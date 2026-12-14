// For tests only: a stand-in for `@/stockfish/engine`, passed to `jest.mock`
// through `jest.requireActual`, whose lite Stockfish never answers. It imports
// nothing of the app's, so the mock's factory loads nothing that reads the engine.

/** Every position the stand-in was asked to search, by the moves before it. */
export const searched: string[] = [];

export const liteStockfish = {
  watch: (line: readonly string[]) => {
    searched.push(line.join(' '));
    return () => {};
  },
};
