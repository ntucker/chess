// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { positionHref } from '@/review/address';
import { themes } from '@/theme/theme';

import { Importer } from './ImportPage';

// Its font needs Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@expo/vector-icons/Ionicons', () => () => null);
// The row's link, as asChild hands it on: pressing the row follows its href.
const mockFollow = jest.fn();
jest.mock('expo-router', () => ({
  Link: ({ href, children }: { href: unknown; children: { props: object } }) =>
    jest
      .requireActual<typeof import('react')>('react')
      .cloneElement(children as never, { onPress: () => mockFollow(href) }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PGN = `[White "Lance5500"]
[Black "TryingHard87"]
[Result "0-1"]
[Site "https://lichess.org/q7ZvsdUF"]

1. d4 d5 2. c4 c6 0-1`;

function render(initial: string) {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <Importer initial={initial} />
      </SilkProvider>,
    ),
  );
  return { host, unmount: () => act(() => root.unmount()) };
}

const byLabel = (host: HTMLElement, label: string) =>
  host.querySelector<HTMLElement>(`[aria-label="${label}"]`);

describe('Importer', () => {
  it('reads a pasted game into a row that opens it on the board, as the side its king picks', () => {
    const { host, unmount } = render(PGN);
    expect(host.textContent).toContain('Lance5500 – TryingHard87');
    expect(byLabel(host, 'Lost')).not.toBeNull();
    act(() => byLabel(host, 'Open as Black')!.click());
    expect(byLabel(host, 'Won')).not.toBeNull();
    act(() => byLabel(host, 'Open Lance5500 – TryingHard87 as Black')!.click());
    expect(mockFollow).toHaveBeenCalledWith(
      positionHref(['d2d4', 'd7d5', 'c2c4', 'c7c6'], 4, 'black', undefined, {
        players: { white: 'Lance5500', black: 'TryingHard87' },
        from: 'https://lichess.org/q7ZvsdUF',
        result: '0-1',
      }),
    );
    unmount();
  });

  it('clears the box, and keeps the side picked for the next game typed in', () => {
    const { host, unmount } = render(PGN);
    act(() => byLabel(host, 'Open as Black')!.click());
    act(() => byLabel(host, 'Clear')!.click());
    expect(host.querySelector('[role="link"]')).toBeNull();
    const box = host.querySelector('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        '1. e4 e5',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(byLabel(host, 'Open White – Black as Black')).not.toBeNull();
    unmount();
  });

  it('shows no row for text that holds no game, and disables a variant', () => {
    const empty = render('hello');
    expect(empty.host.querySelector('[role="link"]')).toBeNull();
    empty.unmount();
    const variant = render('[Variant "Chess960"]\n\n1. e4 e5 *');
    expect(variant.host.querySelector('[role="link"]')?.getAttribute('aria-disabled')).toBe('true');
    variant.unmount();
  });
});
