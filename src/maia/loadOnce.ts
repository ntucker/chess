/**
 * Wraps `load` so that what has the same `key` loads once and later calls
 * share the result. A failed load is forgotten, so asking again tries again.
 */
export function loadOnce<K, V>(
  load: (what: K) => Promise<V>,
  key: (what: K) => unknown = (what) => what,
): (what: K) => Promise<V> {
  const loaded = new Map<unknown, Promise<V>>();
  return (what) => {
    const name = key(what);
    let value = loaded.get(name);
    if (!value) {
      value = load(what);
      value.catch(() => loaded.delete(name));
      loaded.set(name, value);
    }
    return value;
  };
}
