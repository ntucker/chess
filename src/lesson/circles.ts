/**
 * The circles of a graph: positions that moves lead round and back to, like a
 * king and a queen repeating a check. Each key reachable from `start` along
 * `childrenOf` that lies on one, with its circle's keys: two keys have the same
 * list where each leads to the other (Tarjan's strongly connected components
 * of more than one key). A key on none is left out, as most of a guide's are.
 */
export function circlesFrom<K>(
  start: K,
  childrenOf: (key: K) => Iterable<K>,
): Map<K, readonly K[]> {
  const circles = new Map<K, readonly K[]>();
  /** When each key was first visited; `SETTLED` once its circle is known. */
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
        visited.set(met, SETTLED);
        if (circle.length > 1) circles.set(met, circle);
      }
    }
    return earliest;
  };
  visit(start);
  return circles;
}

/** Later than any visit, so a settled key is never the earliest a key leads back to. */
const SETTLED = Infinity;
