import { expect, it } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { InnerScroll } from './InnerScroll';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// In a sheet it doesn't scroll: `Sheet.web.test.tsx`.
it('is kept short in a panel, and scrolls there', () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <InnerScroll accessibilityLabel="People" maxHeight={120}>
        {null}
      </InnerScroll>,
    ),
  );
  const list = getComputedStyle(host.querySelector('[aria-label="People"]')!);
  expect(list.maxHeight).toBe('120px');
  expect(list.overflowY).toBe('auto');
  act(() => root.unmount());
  host.remove();
});
