/**
 * `kept`'s value for `key`, made once and kept among the `limit` most
 * recently asked for, so the boards the pointer moves back and forth between stay.
 * An `undefined` made is made again, unlike `cached`'s.
 */
export function remember<T>(kept: Map<string, T>, key: string, limit: number, make: () => T): T {
  let value = kept.get(key);
  // Asked for again: moved to the newest end, which a Map keeps in order of setting.
  if (value !== undefined) kept.delete(key);
  else value = make();
  kept.set(key, value);
  if (kept.size > limit) kept.delete(kept.keys().next().value!);
  return value;
}

/**
 * `make()`, kept under `owner` and `key`. Unbounded, unlike `remember`, since its keys are bounded by their owner (a lesson's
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

/** `make()`, kept under `owner` until it is asked for with another `input` (compared by identity). */
export function latest<O extends object, I, T>(
  kept: WeakMap<O, { readonly input: I; readonly value: T }>,
  owner: O,
  input: I,
  make: () => T,
): T {
  const last = kept.get(owner);
  if (last && last.input === input) return last.value;
  const value = make();
  kept.set(owner, { input, value });
  return value;
}

/** `first` and each of `rest` made one by `join`, and kept: the same objects give the same one again. */
export const joined = <T extends object>(
  kept: WeakMap<T, { readonly input: T; readonly value: T }>,
  first: T,
  rest: readonly T[],
  join: (all: T, next: T) => T,
): T => rest.reduce((all, next) => latest(kept, all, next, () => join(all, next)), first);
