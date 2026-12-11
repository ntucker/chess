import { Progress, Text } from '@reactive/silk-native';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { finePercent, fineShare } from '@/analysis/quality';
import type { SetupOpportunity } from '@/lesson/opportunities';
import { fonts } from '@/theme/theme';

/** The most a wide panel's card of opportunities shows before it scrolls, the list's or a guide's. */
export const CARD_ROWS_HEIGHT = 320;

/** After a move whose punishment mates (the gain column's tip says so). */
export const MATE_MARK = '#';

/** Beside the opponent's best defence, in a guide's row or a candidate's. */
export const BEST_DEFENCE = { icon: 'shield-half-outline', tip: 'The best defence' } as const;

/**
 * The Set up meter: its icon, its column's tooltip, and the tooltip of a
 * candidate move's chance (`TrapStep`'s `chance`): once that move is played,
 * how often games go on to any of the lesson's traps; or, where the
 * learner's next move sets one, that the set-up is done.
 */
export const SET_UP = {
  icon: 'footsteps-outline',
  tip: "Set up: how often your games get from the board's position, by any move order, to one where the trap is set, where the opponent can make the mistake. – means no games counted.",
  afterMove:
    "After this move: how often the game then reaches a position where one of this lesson's traps is set, if you keep playing for them. Set means the opponent can make the mistake there, not that they do. It counts how often opponents play the moves that follow, not how often this move is played, so it can be higher than this move's own share of games.",
  // In place of the chance where the learner's next move sets one.
  doneIcon: 'checkmark',
  next: 'The set-up is done: after this move, one of yours sets the trap.',
} as const;

/** An opportunity's three meters, left to right: each column's icon, and what it shows in its tooltip. */
export const COLUMNS = [
  { meter: 'setUp', icon: SET_UP.icon, tip: SET_UP.tip },
  {
    meter: 'trapped',
    icon: 'fish-outline',
    tip: 'Trapped: once the trap is set up, how often the opponent walks into the trap by playing the mistake. – means no count for this move.',
  },
  {
    meter: 'gain',
    icon: 'trophy-outline',
    tip: `Gain: each time the opponent is trapped, the winning chances you add by knowing the punishment, rather than playing what most players at your level play; a minus, measured on this device, means playing for it costs more than it wins. – means it isn't measured yet; ${MATE_MARK} beside a move, the punishment mates.`,
  },
] as const;
type Meter = (typeof COLUMNS)[number]['meter'];

/** The gain meter's full width: knowing the punishment adds this much expected score. */
const FULL_GAIN = 0.3;

/** What an opportunity's meters read, each where measured. */
export interface MeterValues {
  /** Set up: how often the learner's games get there. */
  readonly reach?: number;
  /** Trapped: how often the opponent then errs. */
  readonly share?: number;
  /** Gain: what each time adds to the learner's winning chances. */
  readonly gain?: number;
}

/** A measured set-up's meters (`lessonOpportunities`), or none where the list has no row for it. */
export const setupMeters = (setup: SetupOpportunity | undefined): MeterValues => ({
  reach: setup?.reach,
  share: setup?.trapped,
  gain: setup?.gain,
});

/**
 * The three meters (`COLUMNS`), each its number over its bar, `meter` sizing
 * each column. Hidden from screen readers: the row or heading they sit in
 * says them.
 */
export function Meters({ reach, share, gain, meter }: MeterValues & { readonly meter: ViewStyle }) {
  // Each meter's number and how full its bar is, in its column (`COLUMNS`).
  const meters: Record<Meter, { label: string; fill: number }> = {
    setUp: { label: reach === undefined ? '–' : fineShare(reach), fill: reach ?? 0 },
    trapped: { label: share === undefined ? '–' : fineShare(share), fill: share ?? 0 },
    // Signed, so a gain never reads as a loss. A set-up measured on the device can cost more
    // than it pays (`measureSetup` keeps it whatever its payoff): a minus over an empty bar.
    gain: {
      label: gain === undefined ? '–' : `${costs(gain) ? '−' : '+'}${finePercent(Math.abs(gain))}`,
      fill: Math.min(Math.max(gain ?? 0, 0) / FULL_GAIN, 1),
    },
  };
  return (
    <View style={styles.meters} aria-hidden>
      {COLUMNS.map(({ meter: column }) => (
        <View key={column} style={meter}>
          <Text role="caption" tone="secondary" style={styles.mono}>
            {meters[column].label}
          </Text>
          <Progress size="sm" value={meters[column].fill} max={1} />
        </View>
      ))}
    </View>
  );
}

/** The Set up meter said aloud, from its text. */
export const spokenSetUp = (text: string) => `set up in ${text} of games`;

/** A candidate move's chance (`SET_UP.afterMove`), as a screen reader says it: "then set up in 79% of games". */
export const spokenSetUpAfter = (text: string) => `then ${spokenSetUp(text)}`;

/** The meters said aloud, for a row's or heading's label. */
export const spokenMeters = ({ reach, share, gain }: MeterValues) =>
  [
    reach !== undefined && spokenSetUp(fineShare(reach)),
    share !== undefined && `trapped ${fineShare(share)} of the time`,
    gain !== undefined &&
      (costs(gain)
        ? `playing for it costs ${finePercent(-gain)}`
        : `knowing it gains ${finePercent(Math.abs(gain))}`),
  ].filter((part) => part !== false);

/** Whether `gain` costs the learner, by as much as `finePercent` shows: never a minus on 0.0%. */
const costs = (gain: number) => gain < 0 && finePercent(-gain) !== finePercent(0);

const styles = StyleSheet.create({
  meters: { flexDirection: 'row', gap: 6 },
  mono: { fontFamily: fonts.mono },
});

/** The meters' row, which the list's column heads line up with. */
export const metersRow = styles.meters;
