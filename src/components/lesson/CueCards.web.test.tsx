// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';

import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { OpportunityCard } from './CueCards';

jest.mock('@/components/Icon', () => ({ Icon: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The card's text for `props`, over the Berlin's 6.Bc4? Qa5+. */
function cardText(props: Partial<ComponentProps<typeof OpportunityCard>>): string {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <SettingsProvider>
          <OpportunityCard found mistake="Bc4" reply="Qa5+" tried="Qa5+" notes={[]} {...props} />
        </SettingsProvider>
      </SilkProvider>,
    ),
  );
  const text = host.textContent ?? '';
  act(() => root.unmount());
  return text;
}

describe('OpportunityCard', () => {
  it('says the mistake was punished, or which move punishes it', () => {
    expect(cardText({})).toContain('You punished Bc4 with Qa5+.');
    expect(cardText({ found: false, tried: 'a6' })).toContain(
      'Bc4 was a mistake: Qa5+ punishes it.',
    );
  });

  it('says which payoff move the learner missed after punishing it', () => {
    expect(cardText({ payoff: 'Qxe5' })).toContain('You punished Bc4 with Qa5+, but missed Qxe5.');
  });
});
