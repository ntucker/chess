import { StyleSheet, View } from 'react-native';

import { HEADER_BUTTON_SIZE, HeaderButton } from '@/components/HeaderButton';
import { Icon } from '@/components/Icon';
import { CLEAR_OF_SEARCH } from '@/components/opponent/ProfileChoice';
import { iconsOnlyWidth, PillChoice } from '@/components/PillChoice';
import { Tip } from '@/components/Tip';
import { Toggle } from '@/components/Toggle';
import { type LessonMode, movesSwitchApplies } from '@/lesson/guidance';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { PLAYER_DISC } from '@/theme/sideBySide';
import { lineHeightOf } from '@/theme/theme';
import { touchOverlap } from '@/theme/touch';

/** Each mode, named, with the icon a bar short of room for its label shows. */
const MODES = [
  { value: 'explore', label: 'Explore', iconName: 'eye-outline' },
  { value: 'practice', label: 'Practice', iconName: 'eye-off-outline' },
] as const;

const MODE_ICONS = MODES.map((mode) => ({
  ...mode,
  icon: (ink: string) => <Icon name={mode.iconName} size={18} color={ink} />,
}));

interface Props {
  readonly mode: LessonMode;
  readonly onMode: (mode: LessonMode) => void;
}

/**
 * The lesson's switches: Explore or Practice, unless the player's bar holds
 * it (`modeInBar`, `BarControls`), and what the board draws. The mode
 * belongs to the screen; the rest are settings, so they are remembered.
 * Who moves the opponent is the opponent's bar's (`AutoPlay`). They
 * come without a box of their own: what holds them spaces them.
 */
export function LessonControls({
  mode,
  onMode,
  modeInBar,
}: Props & { readonly modeInBar?: boolean }) {
  const { showMoves, showTraps } = useSettings();
  const dispatch = useSettingsDispatch();
  return (
    <>
      {modeInBar ? null : <ModeChoice mode={mode} onMode={onMode} />}
      <View style={styles.toggles}>
        <Toggle
          label="Arrows"
          hint="Draws the next moves on the board as arrows, before you point at one. Also marks how good the move just played was, and the reply that punishes a mistake."
          checked={showMoves}
          disabled={movesSwitchApplies(mode) ? undefined : 'Only in Explore'}
          onChange={(on) => dispatch({ type: 'chosen', choice: { showMoves: on } })}
        />
        <Toggle
          label="Warn of traps"
          hint="Draws a trap's moves on the board before you can fall into it."
          checked={showTraps}
          onChange={(on) => dispatch({ type: 'chosen', choice: { showTraps: on } })}
        />
      </View>
    </>
  );
}

function ModeChoice({ mode, onMode, iconsOnly }: Props & { readonly iconsOnly?: boolean }) {
  return (
    <PillChoice
      label="Mode"
      options={iconsOnly ? MODE_ICONS : MODES}
      value={mode}
      onChange={onMode}
      iconsOnly={iconsOnly}
    />
  );
}

/**
 * A wide page's lesson controls in the player's bar under the board: the
 * mode, as the bar has `room` for it, and a gear opening the rest of the
 * settings (`LessonSettings`), which hold the mode where the bar has none,
 * as on a phone.
 */
export function BarControls({
  onSettings,
  room,
  ...mode
}: Props & {
  readonly onSettings: () => void;
  readonly room: ModeRoom;
}) {
  return (
    <View style={styles.bar}>
      {room === 'none' ? null : (
        <View style={room === 'labels' && styles.barMode}>
          <ModeChoice {...mode} iconsOnly={room === 'icons'} />
        </View>
      )}
      <Tip tip="Settings">
        <HeaderButton
          icon="settings-outline"
          iconSize={19}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          onPress={onSettings}
        />
      </Tip>
    </View>
  );
}

/** The labelled mode's width, which both labels share. */
const MODE_WIDTH = 184;
/** The gear's room beside it, and the gap between them. */
const GEAR_ROOM = HEADER_BUTTON_SIZE.wide + 4;
/** The least room for the labelled mode and the gear. */
const LABELLED_WIDTH = MODE_WIDTH + GEAR_ROOM;
/** The least room for the mode as icons and the gear. */
const ICONS_WIDTH = iconsOnlyWidth(MODES.length) + GEAR_ROOM;

/** How the mode fits the player's bar: labelled, as icons, or not at all (the settings hold it). */
export type ModeRoom = 'labels' | 'icons' | 'none';

/** How much of the room the controls may fill, so the player's name keeps the rest. */
const CONTROLS_SHARE = 2 / 3;
/** How the mode fits in `width`, the room the bar's name and controls share, with the gap between them (PlayerBar's `onRoom`). */
export function modeRoom(width: number): ModeRoom {
  const most = (width - PLAYER_DISC.gap.wide) * CONTROLS_SHARE;
  return most >= LABELLED_WIDTH ? 'labels' : most >= ICONS_WIDTH ? 'icons' : 'none';
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  barMode: { width: MODE_WIDTH },
  toggles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    // No row gap: where the switches wrap (320 px, large text), a finger's room holds the rows apart.
    columnGap: 24,
    marginVertical: touchOverlap(lineHeightOf('label')),
    // The opponent's choice is right under them (`LessonSettings`).
    ...CLEAR_OF_SEARCH,
  },
});
