// For tests only: a stand-in for `@/stockfish/engine`, passed to `jest.mock`
// through `jest.requireActual`, whose lite Stockfish never answers. It imports
// nothing of the app's, so the mock's factory loads nothing that reads the engine.

/** Every search the stand-in was asked for, as `searchedAs` writes it. */
export const searched: string[] = [];

/**
 * A search as `searched` keeps it: the moves before its position, then, for
 * a search of `only` some moves, those in order: "e2e4 only c7c5 e7e5".
 */
export const searchedAs = (line: readonly string[], only?: readonly string[]) =>
  [...line, ...(only ? ['only', ...[...only].sort()] : [])].join(' ');

export const liteStockfish = {
  watch: (
    line: readonly string[],
    _watcher: unknown,
    options?: { readonly only?: readonly string[] },
  ) => {
    searched.push(searchedAs(line, options?.only));
    return () => {};
  },
};
