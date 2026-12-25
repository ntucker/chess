import { afterEach, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { Text } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { ButtonWithControls } from './ButtonWithControls';

// The native project doesn't transform Silk's ES modules.
jest.mock('@reactive/silk-native', () => {
  const { View: MockView } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Pressable: ({ style: _style, ...props }: { style?: unknown }) => <MockView {...props} />,
  };
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

it('is one button natively, its contents and its accessibility actions in it', () => {
  const actions = [{ name: 'step', label: 'Next' }];
  act(() => {
    root = createRoot();
    root.render(
      <ButtonWithControls
        accessibilityLabel="Row"
        accessibilityActions={actions}
        style={() => null}
      >
        <Text>e4</Text>
      </ButtonWithControls>,
    );
  });
  const [row, ...others] = root!.container.children;
  expect(others).toEqual([]);
  expect(row).toMatchObject({
    children: [{ children: ['e4'] }],
    props: {
      accessibilityRole: 'button',
      accessibilityLabel: 'Row',
      accessibilityActions: actions,
    },
  });
});
