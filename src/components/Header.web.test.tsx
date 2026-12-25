// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { readShippedLesson, shippedIds } from '@/lesson/lesson.fixture';
import { pathNames, variationPath } from '@/lesson/select';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { NARROW_PX } from '@/theme/narrow';
import { themes } from '@/theme/theme';

import { Header, PLACE_TYPE } from './Header';

// Their font and the logo need Expo's asset registry, which the web preset doesn't resolve.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
jest.mock('@/assets/images/logo-mark.png', () => 'logo-mark.png');
// The header renders here with no router: the logo's way home is the router test's.
const mockGoHome = jest.fn();
jest.mock('@/components/navigation', () => ({
  ...jest.requireActual<object>('@/components/navigation'),
  useGoHome: () => mockGoHome,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Renders the header with `props`, hands its page to `read`, unmounts it and returns what `read` gave. */
function withHeader<T>(props: Parameters<typeof Header>[0], read: (host: HTMLElement) => T): T {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <SettingsProvider>
          <Header {...props} />
        </SettingsProvider>
      </SilkProvider>,
    ),
  );
  try {
    return read(host);
  } finally {
    act(() => root.unmount());
  }
}

/** The narrow part around `element`, if any. */
const partOf = (element: Element | null) =>
  element?.closest('[data-narrow]')?.getAttribute('data-narrow');

/** The narrow part around each of the header's buttons, by the button's label. */
const buttonParts = (props: Parameters<typeof Header>[0]) =>
  withHeader(props, (host) =>
    Object.fromEntries(
      [...host.querySelectorAll('[aria-label]')].map((button) => [
        button.getAttribute('aria-label'),
        partOf(button),
      ]),
    ),
  );

/** The labels of the header's buttons and links. */
const labels = (props: Parameters<typeof Header>[0]) => Object.keys(buttonParts(props));

/** The narrow part around the header's theme button. */
const themePart = (props: Parameters<typeof Header>[0]) =>
  withHeader(props, (host) => partOf(host.querySelector('[aria-label^="Theme:"]')));

describe('Header', () => {
  it('keeps the source link on every page without settings', () => {
    expect(buttonParts({})).toEqual({ Home: undefined, 'Source code on GitHub': undefined });
  });

  it('makes the logo Start over where the page can start over, else Home', () => {
    expect(labels({ onRestart: () => {} })).toEqual(expect.arrayContaining(['Start over']));
    expect(labels({ onRestart: () => {} })).not.toContain('Home');
    expect(labels({})).toEqual(expect.arrayContaining(['Home']));
    expect(labels({})).not.toContain('Start over');
  });

  it('starts over when the logo is pressed', () => {
    const onRestart = jest.fn();
    withHeader({ onRestart }, (host) =>
      act(() => (host.querySelector('[aria-label="Start over"]') as HTMLElement).click()),
    );
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onRestart).toHaveBeenCalledWith();
  });

  it("makes the logo a link home where the page can't start over", () => {
    const home = withHeader({}, (host) => {
      const link = host.querySelector('[aria-label="Home"]') as HTMLAnchorElement;
      act(() => link.click());
      return [link.tagName, link.getAttribute('href')];
    });
    expect(home).toEqual(['A', '/']);
    expect(mockGoHome).toHaveBeenCalledTimes(1);
  });

  it("takes the way home the page gives in place of the app's", () => {
    mockGoHome.mockClear();
    const onHome = jest.fn();
    withHeader({ onHome }, (host) =>
      act(() => (host.querySelector('[aria-label="Home"]') as HTMLElement).click()),
    );
    expect(onHome).toHaveBeenCalledTimes(1);
    expect(mockGoHome).not.toHaveBeenCalled();
  });

  it("leads with a back button that takes the page's own step back", () => {
    const onPress = jest.fn();
    withHeader({ back: { label: 'Back to the game before', onPress } }, (host) =>
      act(() =>
        (host.querySelector('[aria-label="Back to the game before"]') as HTMLElement).click(),
      ),
    );
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('puts the settings button in the source link’s place on a narrow page', () => {
    expect(
      buttonParts({
        narrowButton: { icon: 'settings-outline', label: 'Settings', onPress: () => {} },
      }),
    ).toEqual({
      Home: undefined,
      'Source code on GitHub': 'wide-only',
      Settings: 'narrow-only',
    });
  });

  it("shows a place beside the name, in the tagline's stead, only where the page asks", () => {
    const read = (placeBesideName?: boolean) =>
      withHeader({ place: { name: 'Review' }, placeBesideName }, (host) => ({
        place: partOf(host.querySelector('[role="heading"]:not([data-narrow])')),
        tagline: host.textContent?.includes('Learn your lines'),
      }));
    // A narrow-only place (narrow.css hides it on a wide page) and the tagline.
    expect(read()).toEqual({ place: 'place', tagline: true });
    expect(read(true)).toEqual({ place: 'place-beside-name', tagline: false });
  });

  it("keeps the case of a move in the place's parent, which its capitals would change", () => {
    const place = { name: '6.Be2', parent: 'Tal (5.d3)' };
    const cases = withHeader({ place }, (host) =>
      [...host.querySelectorAll('[data-narrow="place"] *')]
        .filter((part) => part.children.length === 0 || part.textContent?.startsWith('Tal'))
        .map((part) => [part.textContent, getComputedStyle(part).textTransform]),
    );
    expect(cases).toContainEqual(['Tal (5.d3)', 'uppercase']);
    expect(cases).toContainEqual(['5.d3', 'none']);
  });

  it("leaves out a narrow page's theme button when its narrow button holds the theme", () => {
    const narrowButton = {
      icon: 'settings-outline',
      label: 'Settings',
      onPress: () => {},
    } as const;
    expect(themePart({ narrowButton })).toBeUndefined();
    expect(themePart({ narrowButton: { ...narrowButton, holdsHeaderChoices: true } })).toBe(
      'wide-only',
    );
  });
});

/**
 * The width a 360px page's header leaves its place: the page less its
 * padding each side, the logo (as tall as the header), the theme button
 * and the source link or the settings button in its place (all
 * HeaderButton's size), and Header.tsx's gaps of 8, 12 and 12.
 */
const PLACE_AT_360 =
  360 -
  2 * NARROW_PX['page-space'] -
  NARROW_PX['header-height'] -
  2 * NARROW_PX['header-button-size'] -
  8 -
  2 * 12;

describe('the narrow header place', () => {
  it("fits every shipped line's name on a 360px page by its estimate", () => {
    const tooLong = shippedIds.flatMap((id) => {
      const lesson = readShippedLesson(id);
      return Object.keys(lesson.variations)
        .map((variation) => pathNames(variationPath(lesson, variation)).at(-1)!)
        .filter(
          (name) => name.length * PLACE_TYPE.emPerCharacter * PLACE_TYPE.smallest > PLACE_AT_360,
        );
    });
    // The export measured 224 at 360px; this sum must keep up with the header's layout.
    expect(PLACE_AT_360).toBe(224);
    expect(tooLong).toEqual([]);
  });
});
