import { describe, expect, it } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { PieceGlyph } from './PieceGlyph';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('PieceGlyph', () => {
  // Inline SVG shares the page's ids, even with a screen hidden underneath,
  // where a twin's gradient would paint nothing.
  it('fills each glyph with a gradient of its own, even beside its twin', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() =>
      root.render(
        <>
          <PieceGlyph role="pawn" color="black" size={20} />
          <PieceGlyph role="pawn" color="black" size={20} />
        </>,
      ),
    );
    const ids = [...host.querySelectorAll('linearGradient')].map((gradient) => gradient.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) {
      // Only characters a url() can hold.
      expect(id).toMatch(/^[\w-]+$/);
      expect(host.querySelector(`[fill="url(#${id})"]`)).not.toBeNull();
    }
    act(() => root.unmount());
    host.remove();
  });
});
