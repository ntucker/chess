/**
 * `make()`, kept under `owner` and `key`. Unbounded, unlike the opportunity
 * list's `remember`, since its keys are bounded by their owner (a lesson's
 * set-ups, a guide's rows) and go with it; an `undefined` made is kept too.
 */
export function cached<O extends object, T>(
  kept: WeakMap<O, Map<string, T>>,
  owner: O,
  key: string,
  make: () => T,
): T {
  let byKey = kept.get(owner);
  if (!byKey) kept.set(owner, (byKey = new Map()));
  if (!byKey.has(key)) byKey.set(key, make());
  return byKey.get(key)!;
}
