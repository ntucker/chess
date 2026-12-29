import { Progress, Text } from '@reactive/silk-native';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { finePercent, fineShare, shareText } from '@/analysis/quality';
import { type Color, colorName, opposite } from '@/game/replay';
import type { MeterValues } from '@/lesson/opportunities';
import { gameCountText, personCount } from '@/lesson/share';
import type { TrapBranch } from '@/lesson/trapOdds';
import { gameNoun, type NamedPerson } from '@/profile/person';
import { fonts } from '@/theme/theme';

/** After a move whose punishment mates (the gain column's tip says so). */
export const MATE_MARK = '#';

/** Beside the opponent's best defence, in a guide's row or a candidate's. */
export const BEST_DEFENCE = { icon: 'shield-half-outline', tip: 'The best defence' } as const;

/**
 * The Set up meter: its icon, its column's tooltip, and the check
 * (`doneIcon`) of a candidate move after which the next sets a trap, where
 * no games are counted to say how often the opponent falls in.
 */
export const SET_UP = {
  icon: 'footsteps-outline',
  tip: "Set up: how often your games get from the board's position, by any move order, to one where the trap is set, where the opponent can make the mistake. – means no games counted.",
  doneIcon: 'checkmark',
} as const;

/** The Trapped meter's icon, beside every chance that the opponent falls into a trap. */
export const TRAPPED_ICON = 'fish-outline';

/**
 * What a candidate row says of a trap step (`TrapStep`), for the learner's
 * own traps, or `by`'s where a review compares the learner with the other
 * side's lesson. Chances count the games of `person`, where one is played
 * against, before other players'. Example: "Traps them, with ...Bc5", "Traps
 * White, with ...Bc5".
 */
export function trapWords(by?: Color, person?: NamedPerson) {
  const side = by && colorName(by);
  const rival = by ? colorName(opposite(by)) : 'the opponent';
  const players = 'players at the chosen level';
  const follows = person
    ? `${person.name} plays the moves that follow or, where ${person.name} has no ${gameNoun(person)} from there, ${players} do`
    : `${players} play ${rival}'s moves that follow`;
  return {
    /** The caption of a move after which the next sets the trap `name`. */
    setsNext: (name: string) => `${side ? `${side} sets` : 'You set'} ${name} next`,
    /** That move's check, in its tooltip. */
    next: `The set-up is done: after this move, one of ${side ? `${side}'s moves` : 'yours'} sets the trap.`,
    /** The caption of a move after which the opponent can fall into a trap, `move` the next one to play for it: `short`, so its chance fits beside it on a phone. */
    traps: (move?: string, short = false) =>
      short && move
        ? `Traps with ${move}`
        : `Traps ${side ? rival : 'them'}${move ? `, with ${move}` : ''}`,
    /** How often they then do (`withOdds`), in its tooltip. */
    trapped: `After this move: how often ${rival} then falls into one of this lesson's traps by playing its mistake, if ${side ? `${side} plays` : 'you play'} the best line for it. It counts only how often ${follows}, never how often ${side ? `${side} plays theirs` : 'you play yours'} or how often this move is played.`,
    /** Before that chance, read aloud after a move that sets the trap, which is certain. */
    trappedIn: `${rival} is trapped in`,
    /** The heading of what follows one reply (`TrapBranch`), and how often it is played. */
    after: ({ move, ...played }: NonNullable<TrapBranch['reply']>) => {
      const count = personCount(played);
      return `After ${move} (played ${count ? `in ${gameCountText(count, person && gameNoun(person))}` : shareText(played.share)})`;
    },
    /** An option's heading (`TrapOption`): the learner's move, or none where the opponent falls in before it. */
    option: (move?: string) =>
      move ? `If ${side ? `${side} plays` : 'you play'} ${move}` : 'Straight away',
    mates: `${side ? `${side}'s` : 'Your'} answer mates`,
  };
}

/** What `trapWords` says, of one side's traps. */
export type TrapWords = ReturnType<typeof trapWords>;

/** An opportunity's three meters, left to right: each column's icon, and what it shows in its tooltip. */
export const COLUMNS = [
  { meter: 'setUp', icon: SET_UP.icon, tip: SET_UP.tip },
  {
    meter: 'trapped',
    icon: TRAPPED_ICON,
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

/** The meters said aloud, for a row's or heading's label. */
export const spokenMeters = ({ reach, share, gain }: MeterValues) =>
  [
    reach !== undefined && `set up in ${fineShare(reach)} of games`,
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
