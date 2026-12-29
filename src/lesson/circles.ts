/**
 * The circles of a graph: positions that moves lead round and back to, like a
 * king and a queen repeating a check. Maps each key on a circle, of those
 * reachable from `start` along `childrenOf`, to its circle's keys: every key
 * that it leads to and that leads back, in one list they share. Keys on none
 * are left out. These are Tarjan's strongly connected components.
 */
export function circlesFrom<K>(
  start: K,
  childrenOf: (key: K) => Iterable<K>,
): Map<K, readonly K[]> {
  const circles = new Map<K, readonly K[]>();
  /** When each key was first visited: later than any visit once its circle is known, so it is never the earliest. */
  const visited = new Map<K, number>();
  /** The keys visited whose circle isn't known yet, in the order visited. */
  const open: K[] = [];
  let count = 0;
  /** Visits `key`, and gives when the earliest open key it leads back to was visited: itself if none. */
  const visit = (key: K): number => {
    const own = count++;
    visited.set(key, own);
    open.push(key);
    let earliest = own;
    for (const child of childrenOf(key)) {
      earliest = Math.min(earliest, visited.get(child) ?? visit(child));
    }
    // No key visited since leads back past `key`, so those still open are its circle.
    if (earliest === own) {
      const circle = open.splice(open.lastIndexOf(key));
      for (const met of circle) {
        visited.set(met, Infinity);
        if (circle.length > 1) circles.set(met, circle);
      }
    }
    return earliest;
  };
  visit(start);
  return circles;
}
