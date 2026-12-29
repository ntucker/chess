/** `all` in a random order, each as likely. */
export function shuffled<T>(all: readonly T[]): T[] {
  const order = [...all];
  for (let left = order.length; left > 1; left--) {
    const pick = Math.floor(Math.random() * left);
    [order[pick], order[left - 1]] = [order[left - 1], order[pick]];
  }
  return order;
}
