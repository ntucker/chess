// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { captures } from '@/game/material';
import { replay } from '@/game/replay';
import { themes } from '@/theme/theme';

import { PlayerBar } from './PlayerBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (props: Partial<ComponentProps<typeof PlayerBar>>) =>
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <PlayerBar
          name="Maia 1500"
          detail="Black"
          color="black"
          toMove
          captures={captures(replay([]), 0)}
          {...props}
        />
      </SilkProvider>,
    ),
  );

type LaidOut = Element & { readonly __reactLayoutHandler?: (event: object) => void };

describe('PlayerBar', () => {
  it("turns the disc's ring while the player's engine thinks", () => {
    show({ thinking: true });
    expect(host.querySelector('[role=status]')?.getAttribute('aria-label')).toBe(
      'Maia 1500 is thinking',
    );
    show({ thinking: false });
    expect(host.querySelector('[role=status]')).toBeNull();
  });

  it("fills the disc's ring as its engine downloads, in place of the turning one", () => {
    show({ thinking: true, download: { label: 'Full Stockfish', percent: 42 } });
    const ring = host.querySelector('[role=progressbar]');
    expect(ring?.getAttribute('aria-label')).toBe('Full Stockfish downloading');
    expect(ring?.getAttribute('aria-valuenow')).toBe('42');
    expect(host.querySelector('[role=status]')).toBeNull();
    // Screen readers hear the tip; a mouse or a tap shows it.
    expect(host.textContent).toContain('Full Stockfish: 42% downloaded');
  });

  it('says something shorter, or nothing, on a narrow page', () => {
    const shown = () =>
      Array.from(host.querySelectorAll('[data-narrow$=-only]'), (part) => [
        part.getAttribute('data-narrow'),
        part.textContent,
      ]);
    show({ detail: 'Guessed moves, then plays like a 1500', narrowDetail: 'Guessed' });
    expect(shown()).toEqual([
      ['wide-only', 'Guessed moves, then plays like a 1500'],
      ['narrow-only', 'Guessed'],
    ]);
    show({ narrowDetail: '' });
    expect(shown()).toEqual([['wide-only', 'Black']]);
    show({});
    expect(shown()).toEqual([]);
  });

  it('measures the room of its names and controls together, without what ends the bar', () => {
    const onRoom = jest.fn<(width: number) => void>();
    show({ children: <i data-testid="controls" />, end: <i data-testid="end" />, onRoom });
    // React Native Web keeps a view's onLayout on its element.
    const room = [...host.querySelectorAll<LaidOut>('*')].find(
      (element) => element.__reactLayoutHandler,
    )!;
    expect(room.textContent).toContain('Maia 1500');
    expect(room.querySelector('[data-testid=controls]')).not.toBeNull();
    expect(room.querySelector('[data-testid=end]')).toBeNull();
    const layOut = (width: number, height: number) =>
      room.__reactLayoutHandler!({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
    layOut(150, 60);
    // Hidden under another screen.
    layOut(0, 0);
    expect(onRoom.mock.calls).toEqual([[150]]);
  });
});
