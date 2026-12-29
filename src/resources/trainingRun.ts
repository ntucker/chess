import type { Controller } from '@data-client/react';
import { useQuery } from '@data-client/react';
import { Entity } from '@data-client/rest';

import { explainLoadFailure, NewVersionError } from '@/files/newVersion';
import { maiaNetwork } from '@/maia/models';
import { tuneNetwork } from '@/maia/tuning/tuner';
import { habitRating } from '@/profile/habits';
import { hasAccount, type PersonId, personKey } from '@/profile/person';
import type { ProfileId } from '@/profile/profile';
import { planTraining } from '@/profile/training';

import type { PersonProfile } from './profiles';
import {
  getTraining,
  holdTraining,
  NoRoomError,
  saveTraining,
  sweepTrainings,
  trainedNetwork,
} from './training';

/** Why a training failed: a newer build of the web app replaced its files, or the device can't keep it. */
type TrainingFailure = 'outdated' | 'noRoom' | 'other';

/** The training that runs, one at a time, or how the last one ended. Kept while the app runs. */
export class TrainingRun extends Entity {
  readonly id: string = '';
  /** Who is trained (`personKey`). */
  readonly person: string = '';
  readonly name: string = '';
  /** How much is done, in whole percent; undefined once it ended. */
  readonly percent: number | undefined = undefined;
  readonly failure: TrainingFailure | undefined = undefined;

  /** Whether it is `person` who is, or was, trained. */
  isOf(person: PersonId) {
    return this.person === personKey(person);
  }

  static key = 'TrainingRun';
}

const RUN = { id: 'run' };

export const useTrainingRun = (): TrainingRun | undefined => useQuery(TrainingRun, RUN);

/** The person trained now, and how to stop. */
let running: { readonly person: PersonId; readonly stop: AbortController } | undefined;

/**
 * Trains a network on `person`'s games, or the one there is further on those
 * it hasn't learned from (`planTraining`), and saves it: in the background,
 * whatever screen shows, for as long as the app runs. `TrainingRun` tells how
 * it goes.
 */
export async function trainOn(ctrl: Controller, person: PersonProfile) {
  if (running) return;
  const stop = new AbortController();
  running = { person, stop };
  const report = (now: Partial<Pick<TrainingRun, 'percent' | 'failure'>>) =>
    ctrl.set(TrainingRun, RUN, {
      ...RUN,
      person: personKey(person),
      name: person.name,
      percent: undefined,
      failure: undefined,
      ...now,
    });
  report({ percent: 0 });
  try {
    const { trained } = await getTraining(person);
    const { from, rating, tuning, games, accounts } = planTraining(
      person.accounts,
      habitRating(person),
      trained,
    );
    const network = await (from ? trainedNetwork(from) : maiaNetwork(rating)).read();
    // As large as what comes of it.
    const name = await holdTraining(network);
    let shown = 0;
    const tuned = await tuneNetwork(
      { ...tuning, network },
      (done) => {
        const percent = Math.floor(done * 100);
        if (percent > shown) report({ percent: (shown = percent) });
      },
      stop.signal,
    );
    await saveTraining({ network: name, rating, games, accounts }, tuned);
    await ctrl.expireAll(getTraining);
    report({});
  } catch (error) {
    if (stop.signal.aborted) {
      report({});
    } else {
      console.error(error);
      report({ failure: await failureOf(error) });
    }
    await sweepTrainings();
  } finally {
    running = undefined;
  }
}

async function failureOf(error: unknown): Promise<TrainingFailure> {
  if (error instanceof NoRoomError) return 'noRoom';
  return (await explainLoadFailure(error)) instanceof NewVersionError ? 'outdated' : 'other';
}

/** Stops the training that runs: what it learned is lost. */
export const stopTraining = () => running?.stop.abort();

/** Stops the training that runs if it learns from `account`. */
export function stopTrainingOn(account: ProfileId) {
  if (running && hasAccount(account)(running.person)) stopTraining();
}
