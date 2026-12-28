/**
 * Runs `work` once everything given for the same `name` before it is done, in
 * any tab of the app: for a site that answers one request at a time, or a
 * change another tab may be making.
 *
 * ```ts
 * const pgn = await inTurn('lichess-games', () => fetchGames(name));
 * ```
 */
export const inTurn = <T>(name: string, work: () => Promise<T>): Promise<T> =>
  // The lib's types give a callback's promise back wrapped in another.
  globalThis.navigator?.locks
    ? (navigator.locks.request(name, work) as Promise<T>)
    : afterOthers(name, work);

/** The end of the last work given for each name, where there are no locks: a phone, whose app has no tabs. */
const last = new Map<string, Promise<void>>();

function afterOthers<T>(name: string, work: () => Promise<T>): Promise<T> {
  const mine = (last.get(name) ?? Promise.resolve()).then(work);
  // Only that it ended, so what it brought isn't kept for the next.
  last.set(
    name,
    mine.then(
      () => {},
      () => {},
    ),
  );
  return mine;
}
