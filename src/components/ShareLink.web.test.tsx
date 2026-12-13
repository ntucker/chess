// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { positionHref } from '@/review/address';
import { themes } from '@/theme/theme';

import { ShareLink } from './ShareLink';

// Its font needs Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const button = (host: HTMLElement) => host.querySelector<HTMLElement>('[role="button"]')!;

function render(href: Parameters<typeof ShareLink>[0]['href']) {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <ShareLink href={href} />
      </SilkProvider>,
    ),
  );
  return { host, unmount: () => act(() => root.unmount()) };
}

describe('ShareLink', () => {
  it("copies the position's whole address, and says so", async () => {
    const writeText = jest.fn((_: string) => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    const { host, unmount } = render(positionHref(['e2e4', 'c7c6'], 1, 'black', 'caro-kann'));
    expect(button(host).getAttribute('aria-label')).toBe('Copy a link to this position');
    await act(async () => button(host).click());
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/lesson/caro-kann?moves=e2e4+c7c6&ply=1`,
    );
    expect(button(host).getAttribute('aria-label')).toBe('Link copied');
    unmount();
  });

  it('does nothing outside a secure page, which has no clipboard', async () => {
    Object.assign(navigator, { clipboard: undefined });
    const { host, unmount } = render(positionHref(['e2e4'], 1, 'white'));
    await act(async () => button(host).click());
    expect(button(host).getAttribute('aria-label')).toBe('Copy a link to this position');
    unmount();
  });

  it('shows disabled with nothing to share', () => {
    const { host, unmount } = render(undefined);
    expect(button(host).getAttribute('aria-disabled')).toBe('true');
    unmount();
  });
});
