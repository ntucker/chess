// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';

import { analyze, replay } from '@/game/replay';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { GameStatus } from './GameStatus';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('GameStatus', () => {
  /** The headline's text for a game of `moves` against Maia, whose last move `lastMover` played. */
  const said = (
    moves: readonly string[],
    lastMover = 'Maia',
    person?: ComponentProps<typeof GameStatus>['person'],
  ) => {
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
              person={person}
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

  it('names the person chosen while they reply, and Maia for where they have no game', () => {
    const text = said(['e2e4'], 'Ned', { name: 'Ned', whose: 'Their moves, then' });
    expect(text).toContain('Ned is thinking…');
    expect(text).toContain('Their moves, then Maia plays');
  });
});
