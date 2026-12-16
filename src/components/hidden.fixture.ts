// For tests only: whether a rendered element shows.

/** Whether `node` or a view around it is hidden, as a folded branch's rows are. */
export const hidden = (node: Element | null): boolean =>
  node !== null && (getComputedStyle(node).display === 'none' || hidden(node.parentElement));

/** Whether `node` or a view around it is there for screen readers only (`spokenOnly`). */
export const spokenOnly = (node: Element | null): boolean =>
  node !== null && (getComputedStyle(node).opacity === '0' || spokenOnly(node.parentElement));
