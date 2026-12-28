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

/** The last work given for each name, where there are no locks: a phone, whose app has no tabs. */
const last = new Map<string, Promise<unknown>>();

function afterOthers<T>(name: string, work: () => Promise<T>): Promise<T> {
  // Whether the one before it worked out is its own caller's to know.
  const mine = (last.get(name) ?? Promise.resolve()).then(work, work);
  last.set(name, mine);
  return mine;
}
