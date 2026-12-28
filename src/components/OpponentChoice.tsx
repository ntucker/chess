import { describeOpponent, OPPONENT_PRESETS } from '@/opponent/opponent';
import { useProfile } from '@/resources/profiles';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';

import { FootnoteChoice } from './FootnoteChoice';

const OPTIONS = OPPONENT_PRESETS.map((opponent) => {
  const { level, style } = describeOpponent(opponent);
  return { value: opponent, label: level, hint: style };
});

/**
 * A footnote that picks how hard the opponent plays, easiest first:
 * "Play against 1100 · 1500 · 1900 · Patricia 2250 · … · Full Stockfish".
 */
export function OpponentChoice() {
  const { opponent, profile } = useSettings();
  const beyond = useProfile(profile) !== undefined;
  const dispatch = useSettingsDispatch();
  return (
    <FootnoteChoice
      name="Opponent"
      lead={beyond ? 'Where they have no game' : 'Play against'}
      options={OPTIONS}
      value={opponent}
      onChange={(choice) => dispatch({ type: 'chosen', choice: { opponent: choice } })}
    />
  );
}
