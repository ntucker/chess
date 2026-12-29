import { afterEach, beforeEach, expect, it } from '@jest/globals';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Text } from 'react-native';

import { InnerScroll, InSheet } from './InnerScroll';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const list = async (around: (list: ReactNode) => ReactNode) => {
  await act(async () =>
    root.render(
      around(
        <InnerScroll accessibilityLabel="People" maxHeight={120}>
          <Text>Ned</Text>
        </InnerScroll>,
      ),
    ),
  );
  const people = host.querySelector<HTMLElement>('[aria-label="People"]')!;
  expect(people.textContent).toBe('Ned');
  return people.style.maxHeight;
};

it('is kept short in a panel, and left to the sheet to scroll in one', async () => {
  expect(await list((people) => people)).toBe('120px');
  expect(await list((people) => <InSheet value>{people}</InSheet>)).toBe('');
});
