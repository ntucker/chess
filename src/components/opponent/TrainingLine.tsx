import { useController, useDLE } from '@data-client/react';
import { Button, Progress, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { HeaderButton } from '@/components/HeaderButton';
import { Icon } from '@/components/Icon';
import { InfoMark, Tip } from '@/components/Tip';
import { NEW_VERSION } from '@/files/newVersion';
import { reload } from '@/files/reload';
import { hasAllWanted } from '@/profile/person';
import { FEWEST_GAMES, newGames } from '@/profile/training';
import type { PersonProfile } from '@/resources/profiles';
import { getTraining, stopTraining, trainOn, useTrainingRun } from '@/resources/training';
import { touchTarget } from '@/theme/touch';
import { plural } from '@/words';

/**
 * Trains the guesses at a person's moves on their games, at a press: how far
 * that is while it runs, then how many games it learned from, and a press to
 * tune it further once they have new ones.
 */
export function TrainingLine({ person }: { readonly person: PersonProfile }) {
  const ctrl = useController();
  const trained = useDLE(getTraining, person).data?.trained;
  const run = useTrainingRun();
  const theirs = run?.isOf(person) ? run : undefined;
  if (theirs?.percent !== undefined) return <Running name={person.name} percent={theirs.percent} />;

  const fresh = trained && newGames(person.accounts, trained).length;
  const label = trained ? 'Further tune' : 'Train on this player';
  const waitsFor = whyNot(person, run?.percent !== undefined);
  return (
    <View>
      <View style={styles.line}>
        {trained ? (
          <Tip
            tip={`Where ${person.name} has no game, their moves are guessed by a network trained on ${plural(trained.games, 'game')} of theirs.`}
            style={styles.known}
          >
            <Text role="label" tone="secondary" style={styles.text}>
              Trained on {plural(trained.games, 'game')}
            </Text>
            <InfoMark size={14} />
          </Tip>
        ) : null}
        {fresh === 0 ? null : (
          <Tip
            tip={
              waitsFor ??
              (fresh
                ? `Learn from ${plural(fresh, 'new game')} too.`
                : `Learn from ${person.name}'s games to guess their moves better where they have no game. It takes a few minutes on this device, while you play on.`)
            }
            focusable={!!waitsFor}
          >
            <Button
              size="sm"
              variant="outline"
              disabled={!!waitsFor}
              onPress={() => void trainOn(ctrl, person)}
            >
              <Icon name="barbell-outline" size={15} /> {label}
              {fresh ? ` · ${plural(fresh, 'new game')}` : ''}
            </Button>
          </Tip>
        )}
      </View>
      {theirs?.failure ? <Failure outdated={theirs.failure === 'outdated'} /> : null}
    </View>
  );
}

/** Why nothing was trained, with a reload when a newer build of the web app replaced this one. */
function Failure({ outdated }: { readonly outdated: boolean }) {
  return (
    <View style={styles.line}>
      <Text role="caption" tone="secondary" accessibilityRole="alert" style={styles.text}>
        {outdated ? NEW_VERSION : 'The training failed. Nothing changed.'}
      </Text>
      {outdated ? (
        <Button size="sm" variant="outline" onPress={reload}>
          Reload
        </Button>
      ) : null}
    </View>
  );
}

function Running({ name, percent }: { readonly name: string; readonly percent: number }) {
  return (
    <View style={styles.running}>
      <View style={styles.progress}>
        <Text role="label" tone="secondary">
          Training · {percent}%
        </Text>
        <Progress
          size="sm"
          tone="accent"
          value={percent}
          max={100}
          label={`Training on ${name}'s games`}
        />
      </View>
      <Tip tip="Stop the training. What it learned so far is lost.">
        <HeaderButton
          icon="close"
          iconSize={18}
          accessibilityRole="button"
          accessibilityLabel="Stop the training"
          style={styles.button}
          onPress={stopTraining}
        />
      </Tip>
    </View>
  );
}

/** Why nothing can be trained on `person` now, if so; `busy` while another training runs. */
function whyNot({ name, accounts, games }: PersonProfile, busy: boolean) {
  if (busy) return 'Waits for the other training that runs now.';
  if (!hasAllWanted(accounts)) return `Waits for ${name}'s games to load.`;
  if (games.length < FEWEST_GAMES)
    return `Takes at least ${FEWEST_GAMES} games to learn from. ${name} has ${games.length}.`;
  return undefined;
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  known: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  text: { flexShrink: 1 },
  running: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progress: { flex: 1, gap: 6 },
  button: { minWidth: touchTarget, minHeight: touchTarget },
});
