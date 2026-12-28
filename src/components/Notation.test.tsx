import { expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { Text } from 'react-native';
import { createRoot } from 'test-renderer';

import { Notation } from './Notation';

let mockNotation: 'icons' | 'letters' = 'icons';
jest.mock('@/settings/SettingsProvider', () => ({
  useSettings: () => ({ notation: mockNotation }),
}));
// The native project doesn't transform Silk's ES modules.
jest.mock('@/theme/theme', () => ({ fonts: { figurines: 'figurines' } }));

/** The strings `text` is drawn as, in order. */
const drawn = (text: string) => {
  const root = createRoot();
  act(() => {
    root.render(
      <Text>
        <Notation>{text}</Notation>
      </Text>,
    );
  });
  const strings = root.container
    .queryAll(() => true)
    .flatMap(({ children }) => children.filter((child) => typeof child === 'string'));
  act(() => root.unmount());
  return strings;
};

it("lets Android break a line before Black's move, and finds its piece", () => {
  mockNotation = 'icons';
  expect(drawn('Traps with ...Nxe4').sort()).toEqual(['N', 'Traps with \u200b...', 'xe4']);
  mockNotation = 'letters';
  expect(drawn('Traps with ...Nxe4')).toEqual(['Traps with \u200b...Nxe4']);
});
