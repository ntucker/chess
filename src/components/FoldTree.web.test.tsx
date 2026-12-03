// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Text } from 'react-native';

import { themes } from '@/theme/theme';

import { FoldBranch, type Folding } from './FoldTree';

jest.mock('@expo/vector-icons/Ionicons', () => () => null);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Node {
  readonly name: string;
  readonly children: readonly Node[];
}
const leaf = (name: string): Node => ({ name, children: [] });
const folding: Folding<Node> = {
  children: (node) => node.children,
  key: (node) => node.name,
  startsOpen: () => true,
  toggleLabel: (node) => `Lines of ${node.name}`,
  lineHeight: () => 20,
  row: (node) => <Text testID={node.name}>{node.name}</Text>,
};

let root: Root | undefined;
function render(node: Node) {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <SilkProvider theme={themes.dark}>
        <FoldBranch node={node} depth={0} gutter={false} folding={folding} />
      </SilkProvider>,
    ),
  );
}
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
});

/** Whether the row has the chevron's space (or a chevron) before it. */
const indented = (name: string) =>
  document.querySelector(`[data-testid="${name}"]`)!.previousElementSibling !== null;

describe('FoldBranch', () => {
  it('keeps a chevron’s space before rows under a rule, so they start right of their parent’s text', () => {
    render({ name: 'top', children: [{ name: 'reply', children: [leaf('a'), leaf('b')] }] });
    expect(indented('a')).toBe(true);
    expect(indented('b')).toBe(true);
  });

  it('keeps a chevron’s space at the top only when a row beside it has a chevron', () => {
    render({ name: 'top', children: [leaf('a'), leaf('b')] });
    expect(indented('a')).toBe(false);

    act(() => root?.unmount());
    render({ name: 'top', children: [leaf('a'), { name: 'b', children: [leaf('c')] }] });
    expect(indented('a')).toBe(true);
  });
});
