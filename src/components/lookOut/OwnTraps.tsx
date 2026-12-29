import { Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { fineShare, percent } from '@/analysis/quality';
import { DoubtIcon } from '@/components/lesson/PlayedCount';
import { InfoMark, Tip } from '@/components/Tip';
import { colorName, lineSans, numberedMove, opposite } from '@/game/replay';
import type { OwnTrap } from '@/profile/ownTraps';
import { useOwnTraps } from '@/resources/ownTraps';
import type { Profile } from '@/resources/profiles';
import { plural } from '@/words';

import { FoundList } from './FoundList';
import { LookOutCard } from './LookOutCard';

/** The traps opponents could set for the learner whose games are `profile`. */
export function OwnTraps({ profile }: { readonly profile: Profile }) {
  const { traps, left, failed } = useOwnTraps(profile);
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
      none="None: your moves rarely lead to a trap the app's lessons teach the other side to set."
    >
      {traps.map((trap) => (
        <OwnTrapCard key={trap.line.join(' ')} trap={trap} />
      ))}
    </FoundList>
  );
}

function OwnTrapCard({ trap }: { readonly trap: OwnTrap }) {
  const { line, side, mistake, name, reach, trapped, met, fell, knownPlies, oncePly } = trap;
  return (
    <LookOutCard
      line={line}
      side={side}
      mistake={mistake}
      beside={
        <Text role="label" tone="secondary">
          {fell
            ? `you fell for it ${fell} of ${plural(met, 'time')}`
            : `${percent(trapped)} fall for it`}
        </Text>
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
        {oncePly === undefined ? null : (
          <Tip
            tip={`It rests on ${moveAt(trap, oncePly)}, which you played in only one game, so you may not play it again.`}
            focusable
          >
            <DoubtIcon size={16} />
          </Tip>
        )}
      </View>
    </LookOutCard>
  );

  /** What the reach counts, and how far it is the learner's own games. */
  function reachTip() {
    const rival = colorName(opposite(side));
    const counts = `How often your moves lead here while ${rival} plays for the trap.`;
    return knownPlies === line.length
      ? counts
      : `${counts} From ${moveAt(trap, knownPlies)} on it counts players at your level, since none of your games go there.`;
  }
}

/** The move at place `ply` of `line`, numbered: "5.d3". */
const moveAt = ({ line }: OwnTrap, ply: number) => numberedMove(lineSans(line)[ply], ply + 1);

const styles = StyleSheet.create({
  reach: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Its words wrap rather than push the marks out of the card.
  shrinks: { flexShrink: 1 },
});
