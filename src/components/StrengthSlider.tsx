import {
  elevationBackground,
  Slider,
  Text,
  Tooltip,
  useSliderMarkStyle,
  useTheme,
} from '@reactive/silk-native';
import { useState } from 'react';
import { StyleSheet, Text as InlineText, View } from 'react-native';

import { describeOpponent, type Opponent, OPPONENT_PRESETS, OPPONENTS } from '@/opponent/opponent';
import { type TrainedPerson, useTrainedPerson } from '@/opponent/useOpponent';
import { profileKey } from '@/profile/profile';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { useFontScale } from '@/theme/Narrow';
import { fonts, lineHeightOf } from '@/theme/theme';
import { TOUCH_TARGET } from '@/theme/touch';
import { plural } from '@/words';

import { BEYOND_THEIR_GAMES, PAST_THEIR_GAMES } from './opponent/words';
import { useSpokenHint } from './SpokenHint';
import { InfoMark, Tip } from './Tip';

const WEB = process.env.EXPO_OS === 'web';

/**
 * The slider's stops, easiest first: the presets, and the current step if
 * settings saved another, so it still shows as chosen. `kept`, the step it
 * opened on, stays a stop too, so choosing another doesn't take the stop
 * away from under the thumb.
 */
const stepsFor = (value: Opponent, kept: Opponent) =>
  OPPONENTS.filter(
    (opponent) => OPPONENT_PRESETS.includes(opponent) || opponent === value || opponent === kept,
  );

/** A step's rating as the heading prints it: "1500", or "≈3200" for an estimate. */
function ratingOf(opponent: Opponent) {
  const { rating, estimated } = describeOpponent(opponent);
  return estimated ? `≈${rating}` : String(rating);
}

/**
 * A step as a screen reader says it: "1500, Club", "Stockfish, about 3200,
 * Best move", "Patricia 2250, Expert" (whose name says its rating, `ratedName`).
 */
function spoken(opponent: Opponent) {
  const { level, rating, estimated, ratedName, preset } = describeOpponent(opponent);
  return [level, estimated && !ratedName ? `about ${rating}` : undefined, preset]
    .filter((part) => part !== undefined)
    .join(', ');
}

/**
 * A step's tooltip: how it plays, and that its rating is an estimate where
 * it is one (the "≈" before it).
 */
function aboutOf(opponent: Opponent) {
  const { style, estimated } = describeOpponent(opponent);
  return estimated ? `${style} Its rating is an estimate.` : style;
}

/**
 * The opponent setting on the strength slider: the bar's picker and a phone's
 * settings sheet. With a network trained on the person chosen there is nothing
 * to set, so their rating shows in its place (`TrainedStrength`). `byEdge`: it
 * ends near the screen's edges, as in that sheet.
 */
export function OpponentStrength({ byEdge }: { readonly byEdge?: boolean }) {
  const { opponent, profile } = useSettings();
  const dispatch = useSettingsDispatch();
  const trained = useTrainedPerson();
  if (trained) return <TrainedStrength person={trained} />;
  return (
    <StrengthSlider
      // Another person's starts over, so the stop it keeps (`kept`) is theirs.
      key={profile && profileKey(profile)}
      byEdge={byEdge}
      isFallback={!!profile}
      value={opponent}
      onChoose={(choice) => dispatch({ type: 'chosen', choice: { opponent: choice } })}
    />
  );
}

/** How strong a network trained on a person plays: as they do, so their rating, and what it learned from. */
function TrainedStrength({ person }: { readonly person: TrainedPerson }) {
  const { name, rating, root, games } = person;
  return (
    <Tip
      tip={`Plays like ${name}: their own moves, and where they have no game, Maia's guesses, trained on ${plural(games, 'game')} of theirs from its ${root} level.`}
      style={styles.heading}
    >
      <View style={styles.readout}>
        <Text role="heading">Rated {rating}</Text>
        <Text role="label" tone="secondary">
          Trained on {plural(games, 'game')}
        </Text>
      </View>
      <InfoMark size={INFO_SIZE} style={styles.info} />
    </Tip>
  );
}

interface StrengthProps {
  readonly byEdge: boolean | undefined;
  /** It is for where a person's games don't say, not for the whole game. */
  readonly isFallback: boolean;
  readonly value: Opponent;
  readonly onChoose: (opponent: Opponent) => void;
}

/**
 * The opponent's strength as a rating slider: a stop for each step, easiest
 * first, on a track that breaks where one engine's stops end and the next's
 * begin. Above it, the name, engine and rating of the stop under the thumb, which
 * follow the thumb as it slides; the stop is chosen only as the thumb is let
 * go (or on each key), so sliding across full Stockfish doesn't start its
 * download. Nothing explains itself in standing text: how the stop plays is
 * a tooltip. On the web the heading and slider together are its trigger (a
 * resting mouse, the keyboard's focus, or a tap on the heading shows it); on
 * native only the heading is, since a tap on the slider moves its thumb.
 */
function StrengthSlider({ byEdge, isFallback, value, onChoose }: StrengthProps) {
  // The step it opened on, from its mount: the popover and the sheet unmount it as they close.
  const [kept] = useState(value);
  const steps = stepsFor(value, kept);
  // The stop the thumb is sliding over, until it is let go.
  const [slid, setSlid] = useState<Opponent>();
  const shown = slid ?? value;
  const shownAt = steps.indexOf(shown);
  const { name, preset } = describeOpponent(shown);
  const about = aboutOf(shown);
  const tip = isFallback ? `${BEYOND_THEIR_GAMES}: ${about}` : about;
  const [hinted, hintText] = useSpokenHint(tip);
  const fontScale = useFontScale();
  const heading = (
    <View style={styles.heading}>
      <View style={[styles.readout, fontScale > 1 ? undefined : styles.oneLine]}>
        <Text role="heading" numberOfLines={1}>
          {preset ?? `${name} ${ratingOf(shown)}`}
        </Text>
        {preset ? (
          <Text role="label" tone="secondary">
            {name} <InlineText style={styles.rating}>{ratingOf(shown)}</InlineText>
          </Text>
        ) : null}
        {isFallback ? (
          <Text role="caption" tone="secondary" style={styles.fallback}>
            {PAST_THEIR_GAMES}
          </Text>
        ) : null}
      </View>
      {/* The mark that there is more to say: a tap on the heading says it. */}
      <InfoMark size={INFO_SIZE} style={styles.info} />
    </View>
  );
  const slider = (
    <Slider
      size={SLIDER_SIZE}
      // A rating scale runs left to right in every language.
      dir="ltr"
      accessibilityLabel="Opponent strength"
      {...hinted}
      min={0}
      max={steps.length - 1}
      step={1}
      value={[shownAt]}
      thumbValueText={[spoken(shown)]}
      onValueChange={([index]) => setSlid(steps[index])}
      onValueCommit={([index]) => {
        setSlid(undefined);
        onChoose(steps[index]);
      }}
      style={[styles.slider, byEdge && styles.byEdge]}
    >
      <Track steps={steps} shownAt={shownAt} />
    </Slider>
  );
  return (
    <Tooltip.Root>
      {WEB ? (
        <Tooltip.Trigger>
          {heading}
          {slider}
          {hintText}
        </Tooltip.Trigger>
      ) : (
        // One box, as the trigger is on the web, or the parent's gap would fall between the two.
        <View>
          {/* A tap on the slider moves its thumb, so on native only the heading opens the tip. */}
          <Tooltip.Trigger>{heading}</Tooltip.Trigger>
          {slider}
        </View>
      )}
      {/* Under the popover, clear of the track and of the rating it opened from. */}
      <Tooltip.Content
        side="bottom"
        align="start"
        // On native it opens from the heading's foot, with the slider under it.
        sideOffset={WEB ? TIP_OFFSET : TIP_OFFSET + SLIDER_GAP + SLIDER_ROOM}
      >
        {tip}
      </Tooltip.Content>
    </Tooltip.Root>
  );
}

/** Silk's slider size: the thin track and small thumb. */
const SLIDER_SIZE = 'sm';
/** What the slider takes of the layout, about its thumb's height. */
const SLIDER_ROOM = 20;
/** How far past its box Silk's slider takes a finger on native, above and below. */
const SILK_REACH = WEB ? 0 : 10;
/** How far its box goes past the layout's room, above and below, for a finger's height in all. */
const SLIDER_REACH = (TOUCH_TARGET - SLIDER_ROOM) / 2 - SILK_REACH;
/** Space between the heading and the slider. */
const SLIDER_GAP = 10;
/** A stop's dot on the track. */
const STOP_SIZE = 6;
/** The break in the track between two engines' stops: two slanted strokes with a gap between. */
const BREAK = { width: 12, height: 14, stroke: 2, lean: '20deg' } as const;
/** The mark that the heading has more to say. */
const INFO_SIZE = 16;
/** The room a popover that ends with the slider leaves under it. */
export const SLIDER_FOOT = 16;
/** From the slider's foot to the tooltip: past that room and the popover's border, and 5 px on. */
const TIP_OFFSET = SLIDER_FOOT + 1 + 5;

interface TrackProps {
  readonly steps: readonly Opponent[];
  /** The index of the stop under the thumb. */
  readonly shownAt: number;
}

/** The stops among `steps` (easiest first) with another engine's right before them. */
function engineChanges(steps: readonly Opponent[]) {
  const names = steps.map((step) => describeOpponent(step).name);
  return names.flatMap((name, start) => (start && names[start - 1] !== name ? [start] : []));
}

/**
 * What the slider draws over its track, under its thumb: a dot at each stop,
 * lit up to the thumb, and a break where one engine's stops end and the
 * next's begin (the ratings jump there, and so does the way of playing).
 * Hidden from screen readers, which hear the thumb's own text.
 */
function Track({ steps, shownAt }: TrackProps) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  /** Places something `offset` right of the thumb's center at stop `index` (a half is midway). */
  const at = useSliderMarkStyle();
  // The track's own fill, so a passed stop reads as a bead on it.
  const lit = color.tones.accent.solid;
  return (
    <View aria-hidden style={StyleSheet.absoluteFill}>
      {steps.map((step, index) => (
        <View
          key={step}
          style={[
            styles.stop,
            { backgroundColor: index <= shownAt ? lit : color.tones.neutral.border },
            at(index, -STOP_SIZE / 2),
          ]}
        />
      ))}
      {engineChanges(steps).map((index) => (
        <View
          key={index}
          style={[
            styles.break,
            {
              // The popover's own surface, so the track looks cut.
              backgroundColor: elevationBackground(theme, 'overlay'),
              borderColor: color.textSecondary,
            },
            at(index - 0.5, -BREAK.width / 2),
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  readout: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
  },
  // At the usual text size, what doesn't fit beside a long name ("Grandmaster") wraps out of
  // sight whole, so the slider stays put as the name changes: only ever `fallback`, which the
  // tip says too. Larger text shows it all.
  oneLine: { height: lineHeightOf('heading'), overflow: 'hidden' },
  fallback: { marginLeft: 'auto' },
  // Beside the small text, which stands on the large name's line, under the middle of the row.
  info: { top: 4 },
  // DM Mono, which has the "≈" Instrument Sans lacks.
  rating: { fontFamily: fonts.mono, fontVariant: ['tabular-nums'] },
  // Silk's slider is 100% wide; between these margins it stretches instead, so it doesn't overflow.
  slider: {
    width: 'auto',
    alignSelf: 'stretch',
    height: SLIDER_ROOM + 2 * SLIDER_REACH,
    marginTop: SLIDER_GAP - SLIDER_REACH,
    marginBottom: -SLIDER_REACH,
  },
  // Its end stops clear the 30 dp at a screen's edge where Android takes a drag for Back, past the sheet's 20.
  byEdge: { marginHorizontal: 10 },
  stop: {
    position: 'absolute',
    top: '50%',
    marginTop: -STOP_SIZE / 2,
    width: STOP_SIZE,
    height: STOP_SIZE,
    borderRadius: STOP_SIZE / 2,
  },
  break: {
    position: 'absolute',
    top: '50%',
    marginTop: -BREAK.height / 2,
    width: BREAK.width,
    height: BREAK.height,
    borderLeftWidth: BREAK.stroke,
    borderRightWidth: BREAK.stroke,
    transform: [{ rotate: BREAK.lean }],
  },
});
