import { Text } from '@reactive/silk-native';
import { StyleSheet, Text as Span, View } from 'react-native';

import { fineShare, shareText } from '@/analysis/quality';
import { DoubtIcon, guessText } from '@/components/lesson/PlayedCount';
import { InfoMark, Tip, TIPPED_TEXT } from '@/components/Tip';
import { colorName, lineSans, numberedMove, opposite } from '@/game/replay';
import { bandRatings } from '@/lichess/explorer';
import { estimateSource } from '@/opportunity/walk';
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
      none="None found in the openings your moves allow."
    >
      {traps.map((trap) => (
        <OwnTrapCard key={trap.line.join(' ')} trap={trap} />
      ))}
    </FoundList>
  );
}

function OwnTrapCard({ trap }: { readonly trap: OwnTrap }) {
  const { line, side, mistake, name, reach, share, estimated, met, played, once } = trap;
  // Not "your level": the lessons' counts can stop short of the learner's rating, or no game of theirs is rated.
  const rated = bandRatings(trap.band);
  const players = `lichess players rated ${rated}`;
  const maia = `Maia ${estimateSource({ from: 'lichess', band: trap.band }).rating}'s guess`;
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
              <Span>{`${(estimated ? guessText : shareText)(share)} play it at ${rated}`}</Span>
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
      ? `${maia}, as too few ${players} have been here.`
      : `Of ${players}, as none of your games got here.`;
  }

  /**
   * What the reach counts, and from whom. Other move orders than the card's
   * count too, so it always says who stands in where the learner's games end.
   */
  function reachTip() {
    const rival = colorName(opposite(side));
    const { unmetPly } = trap;
    const example = unmetPly === undefined ? '' : `, as at ${moveAt(trap, unmetPly)}`;
    return `How often your moves lead here while ${rival} plays for the trap. Where none of your games go${example}, it counts ${players}, or ${maia} where few of those go.`;
  }
}

/** The move at place `ply` of `line`, numbered: "5.d3". */
const moveAt = ({ line }: OwnTrap, ply: number) => numberedMove(lineSans(line)[ply], ply + 1);

const styles = StyleSheet.create({
  reach: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Its words wrap rather than push the marks out of the card.
  shrinks: { flexShrink: 1 },
});
