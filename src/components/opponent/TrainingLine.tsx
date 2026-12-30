import { useController, useDLE } from '@data-client/react';
import { Button, Progress, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { InfoMark, Tip } from '@/components/Tip';
import { NEW_VERSION } from '@/files/newVersion';
import { reload } from '@/files/reload';
import { hasAllWanted } from '@/profile/person';
import { FEWEST_GAMES, countNewGames } from '@/profile/training';
import type { PersonProfile } from '@/resources/profiles';
import { forgetTraining, getTraining } from '@/resources/training';
import { stopTraining, trainOn, type TrainingRun, useTrainingRun } from '@/resources/trainingRun';
import { negated, touchPadding, touchTarget } from '@/theme/touch';
import { plural } from '@/words';

import { ACTION_ICON, ACTION_WIDTH, PersonAction } from './PersonAction';

/**
 * Trains the guesses at a person's moves on their games, at a press: how far
 * that is while it runs, then how many games it learned from, with a press to
 * tune it further once there are games it hasn't learned, and one to forget it.
 * Without a person it is only the training that runs, whoever that is on.
 */
export function TrainingLine({ person }: { readonly person: PersonProfile | undefined }) {
  const run = useTrainingRun();
  const isRunning = run?.percent !== undefined;
  const isTheirs = !!person && !!run?.isOf(person);
  if (!person && !isRunning) return null;
  return (
    <View style={styles.lines}>
      {!person || (isRunning && isTheirs) ? null : (
        <Trained person={person} waitsFor={isRunning ? run.name : undefined} />
      )}
      {isRunning ? <Running name={run.name} percent={run.percent} /> : null}
      {isTheirs && run?.failure ? <Failure failure={run.failure} /> : null}
    </View>
  );
}

/** What is trained on `person`, if anything, and the press that trains; while someone else is trained, it `waitsFor` them. */
function Trained({
  person,
  waitsFor,
}: {
  readonly person: PersonProfile;
  readonly waitsFor: string | undefined;
}) {
  const ctrl = useController();
  const { name, accounts } = person;
  const { data } = useDLE(getTraining, person);
  const trained = data?.trained;
  const fresh = trained ? countNewGames(accounts, trained) : 0;
  const whyNot =
    whyWait(person, waitsFor) ??
    (data ? undefined : `Looks for what was learned from ${name}'s games before.`) ??
    (trained && !fresh ? `It has learned from all of ${name}'s games.` : undefined);
  return (
    <View>
      {trained ? (
        <View style={styles.row}>
          <Tip
            tip={`Where ${name} has no game, their moves are guessed by Maia, trained on ${plural(trained.games, 'game')} of theirs.`}
            style={styles.known}
          >
            <Text role="label" tone="secondary" style={styles.text}>
              Trained on {plural(trained.games, 'game')}
            </Text>
            <InfoMark size={14} />
          </Tip>
          <View style={styles.action}>
            <PersonAction
              icon="arrow-undo"
              label="Forget the training"
              tip={`Forget all that was learned from ${name}'s games, and guess their moves from positions like theirs again.`}
              onPress={() => void forgetTraining(ctrl, person)}
            />
          </View>
        </View>
      ) : null}
      <Tip
        tip={
          whyNot ??
          (trained
            ? `Learn from all of ${name}'s games again, with ${plural(fresh, 'new game')}. It takes as long as the first time.`
            : `Learn from ${name}'s games to guess their moves better where they have no game. It takes minutes, longer the more games there are, while you play on. Keep the app open until it's done.`)
        }
        focusable={!!whyNot}
      >
        <Button
          size="sm"
          variant="outline"
          disabled={!!whyNot}
          onPress={() => void trainOn(ctrl, person, trained)}
        >
          <Icon name="barbell-outline" size={15} />{' '}
          {trained ? 'Further tune' : 'Train on this player'}
          {fresh ? ` · ${plural(fresh, 'new game')}` : ''}
        </Button>
      </Tip>
    </View>
  );
}

function Running({ name, percent }: { readonly name: string; readonly percent: number }) {
  return (
    <View style={styles.row}>
      <View style={styles.progress}>
        <Text role="label" tone="secondary">
          Training on {name} · {percent}%
        </Text>
        <Progress
          size="sm"
          tone="accent"
          value={percent}
          max={100}
          label={`Training on ${name}'s games`}
        />
      </View>
      <View style={styles.action}>
        <PersonAction
          icon="close"
          label="Stop the training"
          tip="Stop the training. What it learned so far is lost."
          onPress={stopTraining}
        />
      </View>
    </View>
  );
}

const FAILURES: Readonly<Record<NonNullable<TrainingRun['failure']>, string>> = {
  outdated: NEW_VERSION,
  noRoom: "Nothing was trained: there's no room for it, or the browser saves nothing here.",
  other: 'The training failed. Nothing changed.',
};

/** Why nothing was trained, with a reload when a newer build of the web app replaced this one. */
function Failure({ failure }: { readonly failure: NonNullable<TrainingRun['failure']> }) {
  return (
    <View style={styles.failure}>
      <Text role="caption" tone="secondary" accessibilityRole="alert" style={styles.text}>
        {FAILURES[failure]}
      </Text>
      {failure === 'outdated' ? (
        <Button size="sm" variant="outline" onPress={reload}>
          Reload
        </Button>
      ) : null}
    </View>
  );
}

/** What training on `person` waits for, if anything: first the training of `other`, while it runs. */
function whyWait({ name, accounts, games }: PersonProfile, other: string | undefined) {
  if (other) return `Waits for the training on ${other}.`;
  if (!hasAllWanted(accounts)) return `Waits for ${name}'s games to load.`;
  if (games.length < FEWEST_GAMES)
    return `Takes at least ${FEWEST_GAMES} games to learn from. ${name} has ${games.length}.`;
  return undefined;
}

const styles = StyleSheet.create({
  lines: { gap: 8 },
  failure: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  known: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { flexShrink: 1 },
  // As wide as one of the buttons beside the games, and as far right as the last, to stand under it.
  action: {
    flexDirection: 'row',
    width: ACTION_WIDTH,
    minWidth: touchTarget,
    marginRight: negated(touchPadding(ACTION_ICON, (ACTION_WIDTH - ACTION_ICON) / 2)),
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progress: { flex: 1, gap: 6 },
});
