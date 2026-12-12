import { useId } from 'react';

/**
 * An id for an SVG element that this component's drawing refers to, such as
 * a gradient's `url(#id)`: unique on the page, since inline SVG shares the
 * page's ids (even with screens hidden underneath), and only of characters a
 * `url()` can hold, whatever form React's ids take.
 */
export function useSvgId(prefix: string): string {
  return `${prefix}${useId().replace(/[^\w-]/g, '')}`;
}
