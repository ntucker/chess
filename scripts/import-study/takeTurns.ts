/**
 * `items` handed out first come first served: `take` gives `start` the next
 * free one, at once or when one is given back, and returns what takes it out
 * of the line; `give` hands an item back. The importer's Stockfish engines
 * (./enginePool.ts) and Maia's threads (./maia.ts) take turns this way,
 * under the process's CPU limit (`cpuTurns`, ./cpuGate.ts).
 */
export function takeTurns<T>(items: readonly T[]) {
  const free = [...items];
  const waiting: ((item: T) => void)[] = [];
  return {
    take(start: (item: T) => void): () => void {
      const item = free.shift();
      if (item !== undefined) start(item);
      else waiting.push(start);
      return () => {
        const queued = waiting.indexOf(start);
        if (queued >= 0) waiting.splice(queued, 1);
      };
    },
    give(item: T) {
      const next = waiting.shift();
      if (next) next(item);
      else free.push(item);
    },
  };
}
