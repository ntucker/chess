// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { DataProvider } from '@data-client/react';
import { describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { NOTICE_GROUPS } from '@/licenses/notices';
import { themes } from '@/theme/theme';

import { NoticeRow } from './NoticeRow';

// Its font needs Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@expo/vector-icons/Ionicons', () => () => null);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const patricia = NOTICE_GROUPS.flatMap(({ notices }) => notices).find(
  ({ id }) => id === 'patricia',
)!;

describe('NoticeRow', () => {
  it('opens to its project’s link and its license, and closes again', async () => {
    jest
      .spyOn(patricia, 'text')
      .mockResolvedValue({ default: 'MIT License\n\nCopyright (c) 2024\nAdam Kulju' });
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() =>
      root.render(
        <SilkProvider theme={themes.dark}>
          <DataProvider>
            <NoticeRow notice={patricia} />
          </DataProvider>
        </SilkProvider>,
      ),
    );
    const toggle = host.querySelector<HTMLElement>('[aria-expanded]')!;
    expect(toggle.getAttribute('aria-label')).toBe('Patricia, MIT');
    expect(host.textContent).not.toContain('MIT License');

    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('github.com/Adam-Kulju/Patricia');
    expect(host.textContent).toContain('MIT LicenseCopyright (c) 2024 Adam Kulju');

    act(() => toggle.click());
    expect(host.textContent).not.toContain('MIT License');
    act(() => root.unmount());
  });
});
