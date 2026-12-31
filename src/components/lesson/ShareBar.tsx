import { Text, useTheme } from '@reactive/silk-native';
import type { ReactNode } from 'react';
import { type DimensionValue, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { TheirGames, TheirGuesses } from '@/lesson/view';
import { gameNoun } from '@/profile/person';
import { useFontScale } from '@/theme/Narrow';
import { plural } from '@/words';

/**
 * How often a move is played, as a bar in the row's `tone`: of a person's
 * games, with a tick at how often players at their level play it (`level`),
 * so a move they favour runs past its tick and one they avoid stops short.
 * A guess of how often (`guessed`) is striped.
 * Where its list compares (`compared`) every bar is drawn alike, with or
 * without a tick. Without `share` it is empty, keeping its room. As wide as
 * what holds it where no `width` is given.
 */
export function ShareBar({
  share,
  guessed = false,
  compared,
  level,
  tone,
  width,
}: {
  readonly share: number | undefined;
  readonly guessed?: boolean;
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
        {share === undefined ? null : <Fill guessed={guessed} tone={tone} width={percent(share)} />}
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

function Fill({
  guessed,
  tone,
  width,
}: {
  readonly guessed: boolean;
  readonly tone: string;
  readonly width: DimensionValue;
}) {
  return (
    <View style={[styles.fill, { width }, !guessed && { backgroundColor: tone }]}>
      {guessed ? (
        <Svg width={STRIPED} height={TRACK} style={styles.stripes}>
          <Path d={STRIPES} stroke={tone} strokeWidth={STRIPE} />
        </Svg>
      ) : null}
    </View>
  );
}

/**
 * A key to the bars of a person's moves (`theirs`), whatever each row's tone:
 * how many games they are counted in (theirs that reached this position),
 * which the rows leave to it, or that they are guessed. And to the ticks of
 * players rated like them.
 */
export function ShareKey({ theirs }: { readonly theirs: TheirGames | TheirGuesses }) {
  const guessed = 'guesses' in theirs;
  const { color } = useTheme().theme.semantic;
  const largeText = useFontScale() > 1;
  return (
    <View style={[styles.key, largeText && styles.wraps]} aria-hidden>
      <KeyItem
        mark={
          <View style={styles.keyBar}>
            <Fill guessed={guessed} tone={color.textSecondary} width="100%" />
          </View>
        }
        name={`${theirs.name},`}
      >
        {guessed ? 'guessed' : `${plural(theirs.games, gameNoun(theirs))} here`}
      </KeyItem>
      <KeyItem mark={<View style={[styles.keyTick, { backgroundColor: color.textPrimary }]} />}>
        {`rated ${theirs.rated}`}
      </KeyItem>
    </View>
  );
}

/** What a `mark` stands for. Short of room, the `name` before the words is cut before any words are. */
function KeyItem({
  mark,
  name,
  children,
}: {
  readonly mark: ReactNode;
  readonly name?: string;
  readonly children: string;
}) {
  return (
    <View style={[styles.item, name !== undefined && styles.shrinksFirst]}>
      {mark}
      <View style={styles.words}>
        {name === undefined ? null : (
          <Text role="caption" tone="secondary" numberOfLines={1} style={styles.shrinksFirst}>
            {name}
          </Text>
        )}
        <Text role="caption" tone="secondary" numberOfLines={1} style={styles.shrinks}>
          {children}
        </Text>
      </View>
    </View>
  );
}

const percent = (share: number): DimensionValue => `${share * 100}%`;

const TICK = 2;
const TRACK = 4;
const TICK_HEIGHT = 12;

/** A guess's stripes, leaning as `/`, drawn as wide as any bar, which cuts them to its own width. */
const STRIPED = 240;
const STRIPE = 2;
const STRIPES = Array.from(
  { length: STRIPED / 5 + 1 },
  (_, n) => `M${n * 5 - TRACK - 1} ${TRACK + 1}L${n * 5 + 1} -1`,
).join('');

const styles = StyleSheet.create({
  bar: { height: TICK_HEIGHT, justifyContent: 'center' },
  track: { height: TRACK, borderRadius: TRACK / 2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: TRACK / 2, overflow: 'hidden' },
  // Out of the layout, which would give a row's numbers room for the widest bar.
  stripes: { position: 'absolute', top: 0, left: 0 },
  tick: { position: 'absolute', top: 0, width: TICK, height: TICK_HEIGHT, borderRadius: TICK / 2 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  // Large text can leave the words too little room even with the name cut to nothing.
  wraps: { flexWrap: 'wrap', rowGap: 2 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  words: { flexDirection: 'row', gap: 4, flexShrink: 1 },
  shrinks: { flexShrink: 1 },
  // So much more than its neighbours that they lose nothing, not even a rounded pixel, until it has
  // no more to give.
  shrinksFirst: { flexShrink: 1_000_000 },
  keyBar: { width: 16, height: TRACK },
  keyTick: { width: TICK, height: TICK_HEIGHT, borderRadius: TICK / 2 },
});
