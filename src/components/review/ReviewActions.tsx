import { Button } from '@reactive/silk-native';
import type { Href } from 'expo-router';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { type IconAction, IconActions } from '@/components/IconActions';
import { Tip } from '@/components/Tip';
import { ANSWER_OWNERS } from '@/review/retry';
import { TOUCH_TARGET } from '@/theme/touch';

import { Explore } from './Explore';
import type { ReviewView } from './reviewView';
import { Icon } from '@/components/Icon';

type Props = Pick<ReviewView, 'ply' | 'nextMoment' | 'goto' | 'moment' | 'retry' | 'showAnswer'>;

interface Action extends IconAction {
  readonly name: string;
}

/**
 * Retry and Show best at the move shown, in a game played in Practice; any
 * other game's review shows every answer, so it has neither. Retry works at
 * a move to retry (`Moment.canRetry`); Show best there too, until the answer
 * is revealed.
 */
function retryActions({ moment, retry, showAnswer }: Props): readonly Action[] {
  if (!moment.practice) return [];
  const { answer } = moment;
  const best = answer?.guide
    ? `${ANSWER_OWNERS[answer.quality].within} move`
    : "Stockfish's best move";
  return [
    {
      icon: 'refresh',
      name: 'Retry',
      tip: 'Retry: play this move again',
      onPress: moment.canRetry ? retry : undefined,
    },
    {
      icon: 'bulb-outline',
      name: 'Show best',
      tip: `Show best: ${best} here`,
      onPress: moment.answer && !moment.revealed ? showAnswer : undefined,
    },
  ];
}

/**
 * The review's actions in the panel beside the board: in Practice, Retry and
 * Show best as icons named by their tooltips (`retryActions`); and Next
 * moment (First moment at the start), which goes to the earliest moment not
 * visited yet.
 */
export function ReviewActions(props: Props) {
  const { ply, nextMoment, goto } = props;
  return (
    <View style={styles.row}>
      <IconActions actions={retryActions(props)} />
      <View style={styles.spacer} />
      <NextMoment ply={ply} nextMoment={nextMoment} goto={goto} />
    </View>
  );
}

/**
 * The same actions and Explore on a narrow page, fixed at the screen's foot
 * so they stay in reach while the panel scrolls: buttons a thumb's height, sharing the
 * width, each with its icon and its name. In Practice, whose bar holds four,
 * Explore is its icon alone and Next moment one word.
 */
export function ReviewActionBar(
  props: Props & {
    /** Where Explore goes (`exploreHref`); without one it is disabled. */
    readonly explore?: Href;
  },
) {
  const { ply, nextMoment, goto, explore } = props;
  const actions = retryActions(props);
  const crowded = actions.length > 0;
  return (
    <View role="toolbar" aria-label="Review actions" style={styles.bar}>
      {actions.map(({ icon, name, tip, onPress }) => (
        <Tip key={icon} tip={tip} focusable={!onPress} style={styles.grow}>
          <Button
            variant="outline"
            disabled={!onPress}
            onPress={onPress}
            accessibilityLabel={tip}
            style={styles.barButton}
          >
            <Icon name={icon} size={16} />
            {` ${name}`}
          </Button>
        </Tip>
      ))}
      <Explore href={explore} compact={crowded} box={styles.grow} style={styles.barButton} />
      <View style={styles.grow}>
        <NextMoment
          ply={ply}
          nextMoment={nextMoment}
          goto={goto}
          short={crowded}
          style={styles.barButton}
        />
      </View>
    </View>
  );
}

/**
 * Next moment, or First moment at the start: disabled once every moment
 * has been visited. `short` names it in one word, for the bar's share of a
 * phone's width; screen readers hear the whole name either way.
 */
function NextMoment({
  ply,
  nextMoment,
  goto,
  short,
  style,
}: Pick<Props, 'ply' | 'nextMoment' | 'goto'> & {
  readonly short?: boolean;
  readonly style?: ComponentProps<typeof Button>['style'];
}) {
  const [word, name] = ply === 0 ? ['First', 'First moment'] : ['Next', 'Next moment'];
  return (
    <Button
      disabled={nextMoment === undefined}
      onPress={() => nextMoment !== undefined && goto(nextMoment)}
      accessibilityLabel={name}
      style={style}
    >
      {`${short ? word : name} `}
      <Icon name="arrow-forward" size={15} />
    </Button>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  spacer: { flexGrow: 1 },
  bar: { flexDirection: 'row', gap: 8 },
  // Each takes its label's width and an equal share of the rest, so a long
  // label ("Show best") keeps to one line at large text where thirds would wrap it.
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' },
  // Silk's button keeps to its content's width; here it fills its share.
  barButton: { alignSelf: 'stretch', height: TOUCH_TARGET, paddingHorizontal: 6 },
});
