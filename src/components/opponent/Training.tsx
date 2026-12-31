import { useController, useDLE } from '@data-client/react';
import { Button, Progress, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { InfoMark, Tip } from '@/components/Tip';
import { NEW_VERSION } from '@/files/newVersion';
import { reload } from '@/files/reload';
import { GUESSED_PLIES } from '@/profile/habits';
import { hasAllWanted, type PersonId } from '@/profile/person';
import { FEWEST_GAMES, countNewGames, pastGuesses } from '@/profile/training';
import type { PersonProfile } from '@/resources/profiles';
import { forgetTraining, getTraining, useTrained } from '@/resources/training';
import { stopTraining, trainOn, type TrainingRun, useTrainingRun } from '@/resources/trainingRun';
import { negated, touchPadding, touchTarget } from '@/theme/touch';
import { plural } from '@/words';

import { MenuAction } from './MenuAction';
import { ACTION_ICON, ACTION_WIDTH, PersonAction } from './PersonAction';

/**
 * How far the training that runs is, whoever that is on, with a press to stop
 * it, and why the last one failed, if that was on `person`.
 */
export function TrainingProgress({ person }: { readonly person: PersonProfile | undefined }) {
  const run = useTrainingRun();
  if (run?.percent !== undefined) return <Running name={run.name} percent={run.percent} />;
  return run?.failure && person && run.isOf(person) ? <Failure failure={run.failure} /> : null;
}

/** How many games the network that guesses `person`'s moves learned from, if one was trained on them. */
export function TrainedOn({ person }: { readonly person: PersonId }) {
  const trained = useTrained(person);
  if (!trained) return null;
  const { games, rating } = trained;
  // One trained before whole games were learned stops where the openings do.
  const until = pastGuesses(GUESSED_PLIES, trained)
    ? ` up to move ${GUESSED_PLIES / 2}, where its ${rating} level plays on. Tune it further for whole games.`
    : ', all game long.';
  return (
    <Tip
      tip={`Where ${person.name} has no game, Maia, trained from its ${rating} level on ${plural(games, 'game')} of theirs, guesses their moves${until}`}
      style={styles.known}
    >
      <Text role="label" tone="secondary" style={styles.text}>
        Trained on {plural(games, 'game')}
      </Text>
      <InfoMark size={14} />
    </Tip>
  );
}

/**
 * Trains the guesses at a person's moves on their games, tunes them further
 * once there are games they haven't learned, and forgets it all: nothing of
 * that while they are being trained. Either closes the menu it is in
 * (`onClose`): `TrainingProgress` shows how a training goes, and what is
 * forgotten takes the pressed button with it.
 */
export function TrainingActions({
  person,
  onClose,
}: {
  readonly person: PersonProfile;
  readonly onClose: () => void;
}) {
  const ctrl = useController();
  const run = useTrainingRun();
  const { data } = useDLE(getTraining, person);
  const isRunning = run?.percent !== undefined;
  if (isRunning && run.isOf(person)) return null;
  const { name, accounts } = person;
  const trained = data?.trained;
  const fresh = trained && countNewGames(accounts, trained);
  const whyNot =
    whyWait(person, isRunning ? run.name : undefined) ??
    (data ? undefined : `Looks for what was learned from ${name}'s games before.`) ??
    (fresh === 0 ? `It has learned from all of ${name}'s games.` : undefined);
  const train = () => {
    onClose();
    void trainOn(ctrl, person, trained);
  };
  const forget = () => {
    onClose();
    void forgetTraining(ctrl, person);
  };
  return (
    <>
      <MenuAction
        icon="barbell-outline"
        tip={
          whyNot ??
          (trained
            ? `Learn from all of ${name}'s games again${fresh ? `, with ${plural(fresh, 'new game')}` : ''}. It can take half an hour or more for 2,000 games, less for fewer.`
            : `Learn from ${name}'s games to guess their moves better where they have no game. It can take half an hour or more for 2,000 games, less for fewer, while you play on. Keep the app open until it's done.`)
        }
        onPress={whyNot ? undefined : train}
      >
        {trained
          ? `Further tune${fresh ? ` · ${plural(fresh, 'new game')}` : ''}`
          : `Train on ${name}`}
      </MenuAction>
      {trained ? (
        <MenuAction
          icon="arrow-undo"
          tip={`Forget all that was learned from ${name}'s games, and guess their moves from positions like theirs again.`}
          onPress={forget}
        >
          Forget the training
        </MenuAction>
      ) : null}
    </>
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
  failure: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  known: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { flexShrink: 1 },
  // The button takes a share of a row (`PersonAction`), here one of its own that ends its icon where the line ends.
  action: {
    flexDirection: 'row',
    width: ACTION_WIDTH,
    minWidth: touchTarget,
    marginRight: negated(touchPadding(ACTION_ICON, (ACTION_WIDTH - ACTION_ICON) / 2)),
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progress: { flex: 1, gap: 6 },
});
