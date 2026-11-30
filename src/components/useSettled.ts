import { useEffect, useState } from 'react';

/**
 * `value` once it has stayed the same for `ms`: while it keeps changing, as
 * text does while it is typed, the last value that settled. It starts settled.
 */
export function useSettled<T>(value: T, ms: number) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
