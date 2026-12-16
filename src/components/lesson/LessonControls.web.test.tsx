// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { LessonMode } from '@/lesson/guidance';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { BarControls, LessonControls, type ModeRoom } from './LessonControls';

jest.mock('@/components/Icon', () => ({ Icon: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const render = (mode: LessonMode, modeInBar?: boolean) =>
  act(async () =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <SettingsProvider>
          <LessonControls mode={mode} onMode={() => {}} modeInBar={modeInBar} />
        </SettingsProvider>
      </SilkProvider>,
    ),
  );

const radio = (label: string) =>
  host.querySelector<HTMLElement>(`[role="radio"][aria-label="${label}"]`) ??
  [...host.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (node) => node.textContent === label,
  );

const toggle = (label: string) =>
  host.querySelector<HTMLElement>(`[role="switch"][aria-label="${label}"]`)!;
const moves = () => toggle('Arrows');
const labelOf = (label: string) =>
  [...host.querySelectorAll<HTMLElement>('[data-field-label]')].find(
    (node) => node.textContent === label,
  )!;

/** A press through react-native-web's responder system, which listens for mouse events. */
function tap(element: HTMLElement) {
  const mouse = (type: string, buttons: number) =>
    element.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, buttons }));
  mouse('mousedown', 1);
  mouse('mouseup', 0);
  element.click();
}

/**
 * Silk's Switch turns on the UI thread, which on the web is the next animation
 * frame, and reports back in a microtask after it: wait for the frame, then a
 * task, which runs that microtask first.
 */
const waitForSwitch = () =>
  new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

describe('LessonControls', () => {
  it('disables "Arrows" in Practice, keeping its value', async () => {
    await render('practice');
    expect(moves().getAttribute('aria-disabled')).toBe('true');
    expect(moves().getAttribute('aria-checked')).toBe('true');
    await act(async () => moves().click());
    expect(moves().getAttribute('aria-checked')).toBe('true');
    expect(toggle('Warn of traps').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('says why "Arrows" is disabled, or else what it does, to screen readers too', async () => {
    const description = () => {
      const described = moves().getAttribute('aria-describedby');
      return described && document.getElementById(described)?.textContent;
    };
    await render('practice');
    expect(description()).toBe('Only in Explore');
    await render('explore');
    expect(description()).toMatch(/^Draws the next moves/);
  });

  it('shows why in a tooltip when the disabled switch is tapped', async () => {
    const tip = () => document.querySelector('[role="tooltip"]')?.textContent;
    await render('explore');
    await act(async () => tap(moves()));
    expect(tip()).toBeUndefined();
    await render('practice');
    await act(async () => tap(moves()));
    expect(tip()).toBe('Only in Explore');
  });

  it("shows a switch's hint when its info icon is tapped", async () => {
    const tip = () => document.querySelector('[role="tooltip"]')?.textContent;
    await render('explore');
    const [, trapsHint] = host.querySelectorAll<HTMLElement>('[data-testid="toggle-hint"]');
    await act(async () => tap(trapsHint));
    expect(tip()).toMatch(/^Draws a trap's moves/);
  });

  it('toggles a hinted switch from its label, without its tooltip', async () => {
    const tip = () => document.querySelector('[role="tooltip"]');
    await render('explore');
    const traps = toggle('Warn of traps');
    await act(async () => {
      tap(labelOf('Warn of traps'));
      await waitForSwitch();
    });
    expect(traps.getAttribute('aria-checked')).toBe('true');
    expect(tip()).toBeNull();
  });

  it("says why from a tap on the disabled switch's label too", async () => {
    const tip = () => document.querySelector('[role="tooltip"]')?.textContent;
    await render('practice');
    await act(async () => tap(labelOf('Arrows')));
    expect(tip()).toBe('Only in Explore');
    expect(moves().getAttribute('aria-checked')).toBe('true');
  });

  it('lets "Arrows" change in Explore', async () => {
    await render('explore');
    expect(moves().getAttribute('aria-disabled')).not.toBe('true');
    await act(async () => {
      moves().click();
      await waitForSwitch();
    });
    expect(moves().getAttribute('aria-checked')).toBe('false');
  });
});

describe('the mode', () => {
  it("leaves the settings' switches alone where the player's bar holds it", async () => {
    await render('explore');
    expect(radio('Practice')).toBeDefined();
    await render('explore', true);
    expect(radio('Practice')).toBeUndefined();
    expect(moves()).not.toBeNull();
  });

  const onMode = jest.fn<(mode: LessonMode) => void>();
  const onSettings = jest.fn<() => void>();
  const onRoom = jest.fn<(room: ModeRoom) => void>();
  /** The bar, with its room held above it as the lesson's screen holds it. */
  function Bar() {
    const [room, setRoom] = useState<ModeRoom>('labels');
    return (
      <BarControls
        mode="explore"
        onMode={onMode}
        onSettings={onSettings}
        room={room}
        onRoom={(next) => {
          onRoom(next);
          setRoom(next);
        }}
      />
    );
  }
  const renderBar = () =>
    act(async () =>
      root.render(
        <SilkProvider theme={themes.dark}>
          <Bar />
        </SilkProvider>,
      ),
    );
  /** Lays the bar out `width` px wide, calling its onLayout as react-native-web does. */
  const layOut = (width: number) => {
    const bar = [...host.querySelectorAll('*')].find(
      (element) => '__reactLayoutHandler' in element,
    ) as unknown as { __reactLayoutHandler: (event: object) => void };
    act(() =>
      bar.__reactLayoutHandler({ nativeEvent: { layout: { x: 0, y: 0, width, height: 40 } } }),
    );
  };

  it('switches from the bar, beside the gear to the other settings', async () => {
    await renderBar();
    await act(async () => tap(radio('Practice')!));
    expect(onMode).toHaveBeenCalledWith('practice');
    await act(async () => tap(host.querySelector<HTMLElement>('[aria-label="Settings"]')!));
    expect(onSettings).toHaveBeenCalled();
  });

  it('shows icons where its labels have no room, and leaves for the settings where those have none', async () => {
    await renderBar();
    layOut(130);
    expect(radio('Practice')).toBeDefined();
    layOut(80);
    expect(radio('Practice')).toBeUndefined();
    expect(host.querySelector('[aria-label="Settings"]')).not.toBeNull();
    expect(onRoom).toHaveBeenLastCalledWith('none');
    // The gear alone takes half the room the mode took two thirds of: 100px is 133px with the mode.
    layOut(100);
    expect(onRoom).toHaveBeenLastCalledWith('icons');
    // And with the gear alone again, 300px is room for the labels.
    layOut(80);
    expect(onRoom).toHaveBeenLastCalledWith('none');
    layOut(300);
    expect(onRoom).toHaveBeenLastCalledWith('labels');
  });
});
