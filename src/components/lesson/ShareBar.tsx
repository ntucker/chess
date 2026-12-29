import { Text, useTheme } from '@reactive/silk-native';
import type { ReactNode } from 'react';
import { type DimensionValue, StyleSheet, View } from 'react-native';

import { toneColors } from '@/theme/drawingTones';

/**
 * How often a move is played, as a bar in the row's `tone`: of a person's
 * games, with a tick at how often players at their level play it (`level`),
 * so a move they favour runs past its tick and one they avoid stops short.
 * Where its list compares (`compared`) every bar is drawn alike, with or
 * without a tick. Without `share` it is empty, keeping its room. As wide as
 * what holds it where no `width` is given.
 */
export function ShareBar({
  share,
  compared,
  level,
  tone,
  width,
}: {
  readonly share: number | undefined;
  readonly compared: boolean;
  readonly level?: number;
  readonly tone: string;
  readonly width?: number;
}) {
  const { color } = useTheme().theme.semantic;
  return (
    <View style={[styles.bar, { width }]}>
      <View
        style={[
          styles.track,
          share !== undefined && {
            // Stronger under a tick, so that a tick past the bar still reads as on its track.
            backgroundColor: compared ? color.borderSubtle : color.tones.neutral.subtle,
          },
        ]}
      >
        {share === undefined ? null : (
          <View style={[styles.fill, { width: percent(share), backgroundColor: tone }]} />
        )}
      </View>
      {level === undefined ? null : (
        <View
          style={[
            styles.tick,
            {
              backgroundColor: color.textPrimary,
              left: percent(level),
              // Its left edge at 0%, its right at 100%: never past the bar's ends.
              marginLeft: -TICK * level,
            },
          ]}
        />
      )}
    </View>
  );
}

/** A key to the bars of `name`'s games, and to the ticks of players `rated` like them. */
export function ShareKey({ name, rated }: { readonly name: string; readonly rated: string }) {
  const { color } = useTheme().theme.semantic;
  return (
    <View style={styles.key} aria-hidden>
      <KeyItem mark={<View style={[styles.keyBar, { backgroundColor: toneColors.main }]} />}>
        {name}
      </KeyItem>
      <KeyItem mark={<View style={[styles.keyTick, { backgroundColor: color.textPrimary }]} />}>
        {`rated ${rated}`}
      </KeyItem>
    </View>
  );
}

function KeyItem({ mark, children }: { readonly mark: ReactNode; readonly children: string }) {
  return (
    <View style={styles.item}>
      {mark}
      <Text role="caption" tone="secondary" numberOfLines={1} style={styles.words}>
        {children}
      </Text>
    </View>
  );
}

const percent = (share: number): DimensionValue => `${share * 100}%`;

const TICK = 2;
const TRACK = 4;
const TICK_HEIGHT = 12;

const styles = StyleSheet.create({
  bar: { height: TICK_HEIGHT, justifyContent: 'center' },
  track: { height: TRACK, borderRadius: TRACK / 2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: TRACK / 2 },
  tick: { position: 'absolute', top: 0, width: TICK, height: TICK_HEIGHT, borderRadius: TICK / 2 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  words: { flexShrink: 1 },
  keyBar: { width: 16, height: TRACK, borderRadius: TRACK / 2 },
  keyTick: { width: TICK, height: TICK_HEIGHT, borderRadius: TICK / 2 },
});
