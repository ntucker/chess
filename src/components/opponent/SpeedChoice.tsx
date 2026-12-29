import { Listbox, Popover, useTheme } from '@reactive/silk-native';
import { type ComponentRef, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { SPEED_ICON } from '@/components/speedIcon';
import { oneOf } from '@/context/storage';
import type { Speed } from '@/import/game';
import { gameNoun, gamesAt } from '@/profile/person';
import { PROFILE_SPEEDS } from '@/profile/profile';
import type { PersonProfile } from '@/resources/profiles';
import { useSettingsDispatch } from '@/settings/SettingsProvider';
import { FadingScroll, useFontScale } from '@/theme/Narrow';
import { touchTarget } from '@/theme/touch';
import { capitalized, listed, plural } from '@/words';

import { PersonAction } from './PersonAction';

/** Every pace, among the paces to choose from. */
const ALL = 'all';

/**
 * Which of a person's games count as how they play, those at one pace or
 * all: a button that shows the pace chosen, and opens the paces with how many
 * games are here at each. A pace they have no game at waits for one, unless it
 * is the one chosen.
 */
export function SpeedChoice({
  person,
  speed: chosen,
  onOpen,
}: {
  readonly person: PersonProfile;
  readonly speed: Speed | undefined;
  readonly onOpen: (() => void) | undefined;
}) {
  const dispatch = useSettingsDispatch();
  const { color } = useTheme().theme.semantic;
  const fontScale = useFontScale();
  const [open, setOpen] = useState(false);
  const button = useRef<ComponentRef<typeof View>>(null);
  const { name, games } = person;
  const options: readonly {
    value: Speed | typeof ALL;
    label: string;
    icon: IconName;
    count: number;
  }[] = [
    { value: ALL, label: 'All formats', icon: ALL_ICON, count: games.length },
    ...PROFILE_SPEEDS.map((speed) => ({
      value: speed,
      label: capitalized(speed),
      icon: SPEED_ICON[speed],
      count: gamesAt(games, speed).length,
    })),
  ];
  return (
    <>
      <PersonAction
        ref={button}
        icon={chosen ? SPEED_ICON[chosen] : ALL_ICON}
        label={`Time format: ${chosen ?? 'all'}`}
        tip={
          chosen
            ? `Only ${name}'s ${gameNoun({ speed: chosen })}s count as moves they play. Guesses learn from all their games.`
            : `Count only ${name}'s ${listed(PROFILE_SPEEDS, 'or')} games.`
        }
        on={chosen !== undefined}
        expanded={open}
        onPress={() => {
          onOpen?.();
          setOpen(!open);
        }}
      />
      <Popover.Root open={open} onOpenChange={setOpen} anchor={button}>
        <Popover.Content style={[styles.menu, { width: MENU_WIDTH * fontScale }]}>
          {/* A phone on its side has no room for all of them. */}
          <FadingScroll contentStyle={styles.options}>
            <Listbox.Root
              aria-label={`Which of ${name}'s games count`}
              value={chosen ?? ALL}
              onValueChange={(value) =>
                dispatch({
                  type: 'speedChosen',
                  id: person,
                  speed: oneOf(PROFILE_SPEEDS, value),
                })
              }
            >
              {options.map(({ value, label, icon, count }) => (
                <Listbox.Item
                  key={value}
                  value={value}
                  aria-label={`${label}, ${plural(count, 'game')}`}
                  disabled={!count && value !== ALL && value !== chosen}
                  style={styles.option}
                >
                  <Icon name={icon} size={16} color={color.textSecondary} />
                  <Listbox.ItemText style={styles.label}>{label}</Listbox.ItemText>
                  <Listbox.ItemText tone="secondary">{count}</Listbox.ItemText>
                </Listbox.Item>
              ))}
            </Listbox.Root>
          </FadingScroll>
        </Popover.Content>
      </Popover.Root>
    </>
  );
}

const ALL_ICON = 'time-outline' satisfies IconName;

/** What its longest row needs, "All formats" with four figures. */
const MENU_WIDTH = 216;

const styles = StyleSheet.create({
  menu: { padding: 0 },
  options: { padding: 6, paddingBottom: 6 },
  option: { minHeight: touchTarget, gap: 10 },
  label: { flex: 1 },
});
