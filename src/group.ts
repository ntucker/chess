/** `items` by `keyOf`, each key's items in order, the keys in the order first seen. */
export function groupBy<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key) ?? [];
    groups.set(key, group);
    group.push(item);
  }
  return groups;
}

/** The first of `items` with each key (`keyOf`), in order. */
export const firstOfEach = <T, K>(items: readonly T[], keyOf: (item: T) => K): T[] =>
  [...groupBy(items, keyOf).values()].map(([first]) => first);
