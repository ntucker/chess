// For tests only: a stand-in for `@/stockfish/engine`, passed to `jest.mock`
// through `jest.requireActual`, whose lite Stockfish never answers. It imports
// nothing of the app's, so the mock's factory loads nothing that reads the engine.

/**
 * Every position the stand-in was asked to search, by the moves before it,
 * then the moves a search of only some looks at: "e2e4 only c7c5 e7e5".
 */
export const searched: string[] = [];

export const liteStockfish = {
  watch: (
    line: readonly string[],
    _watcher: unknown,
    options?: { readonly only?: readonly string[] },
  ) => {
    searched.push([...line, ...(options?.only ? ['only', ...options.only] : [])].join(' '));
    return () => {};
  },
};
