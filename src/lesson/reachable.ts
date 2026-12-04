/** Every key reachable from `start` along `children`, `start` included. */
export function reachable<K>(start: K, children: ReadonlyMap<K, readonly K[]>): Set<K> {
  const reached = new Set([start]);
  const stack = [start];
  for (let key = stack.pop(); key !== undefined; key = stack.pop()) {
    for (const child of children.get(key) ?? []) {
      if (!reached.has(child)) {
        reached.add(child);
        stack.push(child);
      }
    }
  }
  return reached;
}
