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
// The sheet's screen is in front.
jest.mock('expo-router', () => ({ useIsFocused: () => true }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const patricia = NOTICE_GROUPS.flatMap(({ notices }) => notices).find(
  ({ id }) => id === 'patricia',
)!;

describe('NoticeRow', () => {
  it('names its license and author, and opens a sheet with its project and license', async () => {
    jest
      .spyOn(patricia, 'text')
      .mockResolvedValue({ default: 'MIT License\n\nCopyright (c) 2024\nAdam Kulju' });
    const host = document.body.appendChild(document.createElement('div'));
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
    const row = host.querySelector<HTMLElement>('[role="button"]')!;
    expect(row.textContent).toBe('PatriciaMITPlays the aggressive opponents · Adam Kulju');
    // Its text loads only once the sheet opens.
    expect(document.querySelector('[aria-modal="true"]')).toBeNull();
    expect(patricia.text).not.toHaveBeenCalled();

    await act(async () => row.click());
    const sheet = document.querySelector('[aria-modal="true"]')!;
    expect(sheet.textContent).toContain('github.com/Adam-Kulju/Patricia');
    expect(sheet.textContent).toContain('MIT LicenseCopyright (c) 2024 Adam Kulju');
    act(() => root.unmount());
    host.remove();
  });
});
