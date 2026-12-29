import { Listbox, Popover, useTheme } from '@reactive/silk-native';
import { type ComponentRef, type ReactNode, type Ref, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { FadingScroll, useFontScale } from '@/theme/Narrow';
import { touchTarget } from '@/theme/touch';
import { plural } from '@/words';

/** One choice of a `CountMenu`, with how many things it keeps. */
export interface CountOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: IconName;
  readonly count: number;
}

/** What the button that opens a `CountMenu` takes of it. */
interface Opener {
  readonly ref: Ref<ComponentRef<typeof View>>;
  readonly expanded: boolean;
  readonly toggle: () => void;
}

interface Props<T extends string> {
  /** Names the choice for screen readers. */
  readonly label: string;
  /** What `count` counts, in the singular: "game". */
  readonly noun: string;
  /** Asked for as the menu opens. The first keeps everything, and can always be chosen; another that keeps nothing can't, unless it is the one chosen. */
  readonly options: () => readonly CountOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  /** Its width at the usual text size: what its longest row needs. */
  readonly width: number;
  /** The button that opens it. */
  readonly children: (opener: Opener) => ReactNode;
}

/** A button that opens a menu of which of some things to keep, each choice with how many it keeps. */
export function CountMenu<T extends string>({
  label,
  noun,
  options,
  value: chosen,
  onChange,
  width,
  children,
}: Props<T>) {
  const { color } = useTheme().theme.semantic;
  const fontScale = useFontScale();
  const [open, setOpen] = useState(false);
  const button = useRef<ComponentRef<typeof View>>(null);
  const listed = open ? options() : [];
  return (
    <>
      {children({ ref: button, expanded: open, toggle: () => setOpen(!open) })}
      <Popover.Root open={open} onOpenChange={setOpen} anchor={button}>
        <Popover.Content style={[styles.menu, { width: width * fontScale }]}>
          {/* A phone on its side has no room for all of them. */}
          <FadingScroll contentStyle={styles.options}>
            <Listbox.Root
              aria-label={label}
              value={chosen}
              onValueChange={(value) => {
                const picked = listed.find((option) => option.value === value);
                if (picked) onChange(picked.value);
              }}
            >
              {listed.map(({ value, label, icon, count }, n) => (
                <Listbox.Item
                  key={value}
                  value={value}
                  aria-label={`${label}, ${plural(count, noun)}`}
                  disabled={!count && n > 0 && value !== chosen}
                  style={styles.option}
                >
                  {icon ? <Icon name={icon} size={16} color={color.textSecondary} /> : null}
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

const styles = StyleSheet.create({
  menu: { padding: 0 },
  options: { padding: 6, paddingBottom: 6 },
  option: { minHeight: touchTarget, gap: 10 },
  label: { flex: 1 },
});
