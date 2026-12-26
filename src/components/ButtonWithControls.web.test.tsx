// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Pressable, SilkProvider } from '@reactive/silk-native';
import { act, type ComponentRef, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { View } from 'react-native';

import { themes } from '@/theme/theme';

import { ButtonWithControls } from './ButtonWithControls';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const onPress = jest.fn();
const row = createRef<ComponentRef<typeof View>>();
let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <ButtonWithControls
          ref={row}
          accessibilityLabel="Row"
          aria-describedby="hint"
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
          onPress={onPress}
        >
          <Pressable accessibilityRole="button" accessibilityLabel="Chip" />
        </ButtonWithControls>
      </SilkProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const button = () => host.querySelector<HTMLElement>('[aria-label="Row"]')!;

describe('ButtonWithControls, on the web', () => {
  it('gives the keyboard its button, then the control in it, and nothing else', () => {
    const stops = [...host.querySelectorAll<HTMLElement>('*')].filter((each) => each.tabIndex >= 0);
    expect(stops.map((each) => each.getAttribute('aria-label'))).toEqual(['Row', 'Chip']);
  });

  it('describes its button, which is where a screen reader lands', () => {
    expect(button().getAttribute('role') ?? button().localName).toBe('button');
    expect(button().getAttribute('aria-describedby')).toBe('hint');
  });

  it('shows the row pressed while Space holds its button, and presses once as it lifts', () => {
    const opacity = () => getComputedStyle(row.current as unknown as HTMLElement).opacity;
    const space = (type: 'keydown' | 'keyup') =>
      act(() => {
        button().dispatchEvent(new KeyboardEvent(type, { key: ' ', bubbles: true }));
      });
    act(() => button().focus());
    expect(opacity()).toBe('1');
    space('keydown');
    expect(opacity()).toBe('0.5');
    expect(onPress).not.toHaveBeenCalled();
    space('keyup');
    act(() => button().click());
    expect(opacity()).toBe('1');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('leaves the pointer to the row around the button, whose box the ref measures', () => {
    const box = row.current as unknown as HTMLElement;
    expect(button().parentElement).toBe(box);
    expect(getComputedStyle(button()).pointerEvents).toBe('none');
    expect(getComputedStyle(box).display).not.toBe('contents');
    // The wrapper that takes the presses lays out nothing.
    expect(getComputedStyle(box.parentElement!).display).toBe('contents');
  });

  it("selects no text under a press, as a button doesn't", () => {
    expect(getComputedStyle(row.current as unknown as HTMLElement).userSelect).toBe('none');
  });
});
