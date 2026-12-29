import { Text } from '@reactive/silk-native';
import { StyleSheet, Text as Span, View } from 'react-native';

import { fineShare, shareText } from '@/analysis/quality';
import { DoubtIcon, guessText } from '@/components/lesson/PlayedCount';
import { InfoMark, Tip, TIPPED_TEXT } from '@/components/Tip';
import { colorName, lineSans, numberedMove, opposite } from '@/game/replay';
import type { OwnTrap } from '@/profile/ownTraps';
import { useOwnTraps } from '@/resources/ownTraps';
import type { Profile } from '@/resources/profiles';
import { plural } from '@/words';

import { FoundList } from './FoundList';
import { LookOutCard } from './LookOutCard';

/** The traps opponents could set for the learner whose games are `profile`. */
export function OwnTraps({ profile }: { readonly profile: Profile }) {
  const { traps, assumed, left, failed } = useOwnTraps(profile);
  return (
    <FoundList
      working={
        left
          ? {
              label: 'Looking for traps',
              text: `${plural(left, 'opening')} left to look through`,
              tip: "The traps the app's lessons teach the other side to set, in the openings your moves allow.",
            }
          : undefined
      }
      unfinished="Some openings could not be looked through."
      failed={failed}
      none="None found in the openings your moves allow."
    >
      {traps.map((trap) => (
        <OwnTrapCard key={trap.line.join(' ')} trap={trap} assumed={assumed} />
      ))}
    </FoundList>
  );
}

function OwnTrapCard({
  trap,
  assumed,
}: {
  readonly trap: OwnTrap;
  /** The rating of the players it counts, where the learner's is not known. */
  readonly assumed: number | undefined;
}) {
  const { line, side, mistake, name, reach, share, estimated, met, played, unmetPly, once } = trap;
  const level = `at ${assumed ?? 'your level'}`;
  return (
    <LookOutCard
      line={line}
      side={side}
      mistake={mistake}
      beside={
        met ? (
          <Text role="label" tone="secondary">{`${played} of your ${plural(met, 'game')}`}</Text>
        ) : (
          <Tip tip={shareTip()} focusable>
            <Text role="label" tone="secondary" style={TIPPED_TEXT}>
              <Span>{`${(estimated ? guessText : shareText)(share)} play it ${level}`}</Span>
            </Text>
          </Tip>
        )
      }
    >
      {name ? <Text role="label">{name}</Text> : null}
      <View style={styles.reach}>
        <Tip tip={reachTip()} style={[styles.reach, styles.shrinks]} focusable>
          <Text role="label" tone="secondary" style={styles.shrinks}>
            {`You allow it in ${fineShare(reach)} of games`}
          </Text>
          <InfoMark size={14} />
        </Tip>
        {once ? (
          <Tip
            tip="It rests on a move you played in only one game, so you may not play it again."
            focusable
          >
            <DoubtIcon size={16} />
          </Tip>
        ) : null}
      </View>
    </LookOutCard>
  );

  /** Whose games `share` is of. */
  function shareTip() {
    return estimated
      ? `Maia's guess, as too few players ${level} have been here.`
      : `Of players ${level}, as none of your games got here.`;
  }

  /**
   * What the reach counts, and from whom. Other move orders than the card's
   * count too, so it always says who stands in where the learner's games end.
   */
  function reachTip() {
    const rival = colorName(opposite(side));
    const example = unmetPly === undefined ? '' : `, as at ${moveAt(trap, unmetPly)}`;
    return `How often your moves lead here while ${rival} plays for the trap. Where none of your games go${example}, it counts players ${level}, or Maia's guess where few of those go.`;
  }
}

/** The move at place `ply` of `line`, numbered: "5.d3". */
const moveAt = ({ line }: OwnTrap, ply: number) => numberedMove(lineSans(line)[ply], ply + 1);

const styles = StyleSheet.create({
  reach: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Its words wrap rather than push the marks out of the card.
  shrinks: { flexShrink: 1 },
});
