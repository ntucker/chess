import { expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { StyleSheet, Text } from 'react-native';
import { createRoot } from 'test-renderer';

import { Notation } from './Notation';

let mockNotation: 'icons' | 'letters' = 'icons';
jest.mock('@/settings/SettingsProvider', () => ({
  useSettings: () => ({ notation: mockNotation }),
}));
// The native project doesn't transform Silk's ES modules.
jest.mock('@/theme/theme', () => ({ fonts: { figurines: 'figurines' } }));

/** What a text draws of `text`: strings, and pieces as [font, letter]. */
const drawn = (text: string) => {
  const root = createRoot();
  act(() => {
    root.render(
      <Text>
        <Notation>{text}</Notation>
      </Text>,
    );
  });
  const [line] = root.container.children;
  if (typeof line === 'string') throw new Error('the text is drawn in no element');
  const parts = line.children.map((part) =>
    typeof part === 'string'
      ? part
      : [StyleSheet.flatten(part.props.style).fontFamily, ...part.children],
  );
  act(() => root.unmount());
  return parts;
};

it("lets Android break a line before Black's move, and draws its piece", () => {
  mockNotation = 'icons';
  expect(drawn('Traps with ...Nxe4')).toEqual(['Traps with \u200b...', ['figurines', 'N'], 'xe4']);
  mockNotation = 'letters';
  expect(drawn('Traps with ...Nxe4')).toEqual(['Traps with \u200b...Nxe4']);
});
