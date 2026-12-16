import { StyleSheet, View } from 'react-native';

import { HEADER_BUTTON_SIZE, HeaderButton } from '@/components/HeaderButton';
import { Icon } from '@/components/Icon';
import { NAME_GROW } from '@/components/PlayerBar';
import { iconsOnlyWidth, PillChoice } from '@/components/PillChoice';
import { Tip } from '@/components/Tip';
import { Toggle } from '@/components/Toggle';
import { type LessonMode, movesSwitchApplies } from '@/lesson/guidance';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';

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
 * Who moves the opponent is the opponent's bar's (`AutoPlay`).
 */
export function LessonControls({
  mode,
  onMode,
  modeInBar,
}: Props & { readonly modeInBar?: boolean }) {
  const { showMoves, showTraps } = useSettings();
  const dispatch = useSettingsDispatch();
  return (
    <View style={styles.controls}>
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
    </View>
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
 * mode, and a gear opening the rest of the settings (`LessonSettings`).
 * They share the bar's room with the player's name (`barParts`). The
 * mode shows its icons alone where its labels don't fit, and leaves for the
 * settings where its icons don't either, as on a phone. The screen holds
 * its `room`, which the settings read too.
 */
export function BarControls({
  onSettings,
  room,
  onRoom,
  ...mode
}: Props & {
  readonly onSettings: () => void;
  readonly room: ModeRoom;
  /** The room the bar measures, at each layout. */
  readonly onRoom: (room: ModeRoom) => void;
}) {
  return (
    <View
      style={[styles.bar, room === 'none' && styles.barGear]}
      onLayout={(event) => onRoom(modeRoom(event.nativeEvent.layout.width, room))}
    >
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

/**
 * The bar's parts of the room it shares with the name: two to the name's one
 * with the mode, and as many as the name with the gear alone.
 */
const MODE_PARTS = 2 * NAME_GROW;
const barParts = (room: ModeRoom) => (room === 'none' ? NAME_GROW : MODE_PARTS);
/** The room the bar shares with the name, from the bar's width laid out as `room`. */
const sharedRoom = (width: number, room: ModeRoom) =>
  (width * (barParts(room) + NAME_GROW)) / barParts(room);
/**
 * How the mode fits, from the bar's width laid out as `room`: judged by the
 * bar's width holding the mode, so a window shows the same bar however it got there.
 */
function modeRoom(width: number, room: ModeRoom): ModeRoom {
  const withMode = (sharedRoom(width, room) * MODE_PARTS) / (MODE_PARTS + NAME_GROW);
  return withMode >= LABELLED_WIDTH ? 'labels' : withMode >= ICONS_WIDTH ? 'icons' : 'none';
}

const styles = StyleSheet.create({
  controls: { gap: 14 },
  // Its parts of the room (`barParts`), its controls at the end, and never less than the gear.
  bar: {
    flexGrow: MODE_PARTS,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: GEAR_ROOM,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  barMode: { width: MODE_WIDTH },
  barGear: { flexGrow: barParts('none') },
  toggles: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 10 },
});
