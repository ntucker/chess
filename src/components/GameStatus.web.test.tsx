// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { NEW_VERSION, NewVersionError } from '@/files/newVersion';
import { analyze, replay } from '@/game/replay';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { GameStatus, StatusHeadline } from './GameStatus';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = Partial<Parameters<typeof StatusHeadline>[0]>;

/** A detached `host`, a `draw` that renders a headline there with `props`, and `unmount`. */
function mount() {
  const host = document.createElement('div');
  const root = createRoot(host);
  const draw = (props: Props) =>
    act(() =>
      root.render(
        <SilkProvider theme={themes.dark}>
          <SettingsProvider>
            <StatusHeadline eyebrow="Line" title="Your move." detail="Play here." {...props} />
          </SettingsProvider>
        </SilkProvider>,
      ),
    );
  return { host, draw, unmount: () => act(() => root.unmount()) };
}

/** Renders the headline, and reads its host with `read`. */
function render<T>(props: Props, read: (host: HTMLElement) => T) {
  const { host, draw, unmount } = mount();
  draw(props);
  const result = read(host);
  unmount();
  return result;
}

/**
 * What a narrow page draws: the headline's own part, the full headline's,
 * and the short line, hidden from screen readers.
 */
function narrowParts(props: Props) {
  return render(props, (host) => ({
    headline: host.firstElementChild?.getAttribute('data-narrow') ?? undefined,
    full: host
      .querySelector('[role="heading"]')
      ?.closest('[data-narrow]')
      ?.getAttribute('data-narrow'),
    line: host.querySelector('[data-narrow="narrow-only"][aria-hidden="true"]')?.textContent,
  }));
}

describe('StatusHeadline', () => {
  it('draws what it leads to under it', () => {
    expect(render({ action: <span>Review the game</span> }, (host) => host.textContent)).toContain(
      'Play here.Review the game',
    );
  });

  it('draws the full headline on a narrow page without news', () => {
    expect(narrowParts({})).toEqual({ headline: undefined, full: undefined, line: undefined });
  });

  it('runs the title into its detail, and keeps the full headline for screen readers', () => {
    expect(narrowParts({ title: 'Off the guide.', news: 'all' })).toEqual({
      headline: undefined,
      full: 'wide-only-spoken',
      line: 'Off the guide. Play here.',
    });
  });

  it('draws the detail alone when only it is news', () => {
    expect(narrowParts({ news: 'detail' }).line).toBe('Play here.');
  });

  it('keeps the headline for screen readers only when none of it is news', () => {
    expect(narrowParts({ news: 'none' })).toMatchObject({
      headline: 'wide-only-spoken',
      line: undefined,
    });
  });

  it('quiet, draws only what it leads to, keeping the rest for screen readers', () => {
    const read = (props: Props) =>
      render({ quiet: true, ...props }, (host) => {
        let hidden = false;
        for (
          let at = host.querySelector('[role="heading"]');
          at && at !== host;
          at = at.parentElement
        ) {
          hidden ||= getComputedStyle(at).opacity === '0';
        }
        return {
          eyebrow: host.textContent?.includes('Line'),
          titleSpokenOnly: hidden,
          action: host.textContent?.includes('Review the game'),
        };
      });
    expect(read({})).toEqual({ eyebrow: false, titleSpokenOnly: true, action: false });
    expect(read({ action: <span>Review the game</span> })).toEqual({
      eyebrow: false,
      titleSpokenOnly: true,
      action: true,
    });
  });

  it('draws the detail beside a failure, so its retry has a reason', () => {
    const failure = { who: 'Maia', error: new Error('down'), onRetry: () => {} };
    expect(narrowParts({ news: 'none', failure })).toMatchObject({
      headline: undefined,
      line: 'Play here.',
    });
  });

  it.each([
    ['a retry', new Error('down'), "Maia didn't answer.Try again"],
    ['a reload', new NewVersionError(), `${NEW_VERSION}Reload`],
    [
      'what the app needs',
      new NewVersionError({ needs: 'an app update' }),
      'Maia needs an app update.',
    ],
  ])('offers %s for a failure', (_, error, said) => {
    const failure = { who: 'Maia', error, onRetry: () => {} };
    const line = render(
      { failure },
      (host) => host.firstElementChild?.lastElementChild?.textContent,
    );
    expect(line).toBe(said);
  });
  it('announces the title with its tip, in one live region that stays as the tip comes', () => {
    const { host, draw, unmount } = mount();
    draw({});
    const live = host.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe('Your move.');
    draw({ title: 'A brief appearance.', titleTip: 'Too few moves.' });
    expect(host.querySelector('[aria-live="polite"]')).toBe(live);
    expect(live?.textContent).toBe('A brief appearance.Too few moves.');
    unmount();
  });
});

describe('GameStatus', () => {
  /** The headline's text for a game of `moves` against Maia, whose last move `lastMover` played. */
  const said = (moves: readonly string[], lastMover = 'Maia') => {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() =>
      root.render(
        <SilkProvider theme={themes.dark}>
          <SettingsProvider>
            <GameStatus
              playerColor="white"
              latest={analyze(replay(moves).at(-1)!)}
              total={moves.length}
              opponent={1500}
              lastMover={lastMover}
              thinking
              onRetry={() => {}}
              review="/review"
            />
          </SettingsProvider>
        </SilkProvider>,
      ),
    );
    const text = host.querySelector('[aria-live="polite"]')?.parentElement?.textContent;
    act(() => root.unmount());
    return text;
  };

  it('credits the move to who played it, though Maia plays on', () => {
    expect(said(['e2e4', 'e7e5'], 'Patricia')).toContain('Patricia played e5.');
  });

  it('names Maia while it thinks', () => {
    expect(said(['e2e4'])).toContain('Maia is thinking…');
  });
});
