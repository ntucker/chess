// For tests only: whether a rendered element shows.

/** Whether `node` or a view around it is hidden, as a folded branch's rows are. */
export const hidden = (node: Element | null): boolean =>
  node !== null && (getComputedStyle(node).display === 'none' || hidden(node.parentElement));
