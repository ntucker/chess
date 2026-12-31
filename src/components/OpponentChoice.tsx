import { describeOpponent, OPPONENT_PRESETS } from '@/opponent/opponent';
import { useKnownOpponent } from '@/opponent/useOpponent';
import { useTrained } from '@/resources/training';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';

import { FootnoteChoice } from './FootnoteChoice';
import { BEYOND_THEIR_GAMES } from './opponent/words';

const OPTIONS = OPPONENT_PRESETS.map((opponent) => {
  const { level, style } = describeOpponent(opponent);
  return { value: opponent, label: level, hint: style };
});

/**
 * A footnote that picks how hard the opponent plays, easiest first:
 * "Play against 1100 · 1500 · 1900 · Patricia 2250 · … · Full Stockfish".
 * Nothing to pick where a network trained on the person chosen plays (`useOpponent`),
 * or until it is known whether one does. With nobody chosen it always shows, so the pre-rendered
 * page has it.
 */
export function OpponentChoice() {
  const { opponent, profile } = useSettings();
  const dispatch = useSettingsDispatch();
  const trained = useTrained(profile);
  const isKnown = useKnownOpponent() !== undefined;
  if (trained || (profile && !isKnown)) return null;
  return (
    <FootnoteChoice
      name="Opponent"
      lead={profile ? BEYOND_THEIR_GAMES : 'Play against'}
      options={OPTIONS}
      value={opponent}
      onChange={(choice) => dispatch({ type: 'chosen', choice: { opponent: choice } })}
    />
  );
}
