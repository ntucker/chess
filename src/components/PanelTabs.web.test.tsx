// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { themes } from '@/theme/theme';

import { PanelTabs } from './PanelTabs';

jest.mock('@/components/Icon', () => ({ Icon: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const TABS = [
  { value: 'one', label: 'One', icon: 'play-outline' },
  { value: 'two', label: 'Two', icon: 'sparkles' },
] as const;

describe('PanelTabs', () => {
  it('marks the chosen tab and asks for another when pressed', async () => {
    const onChange = jest.fn<(value: 'one' | 'two') => void>();
    await act(async () =>
      root.render(
        <SilkProvider theme={themes.dark}>
          <PanelTabs label="Panel" tabs={TABS} value="one" onChange={onChange} />
        </SilkProvider>,
      ),
    );
    expect(host.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Panel');
    const tabs = [...host.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabs.map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([
      ['One', 'true'],
      ['Two', 'false'],
    ]);
    await act(async () => tabs[1].click());
    expect(onChange).toHaveBeenCalledWith('two');
  });
});
