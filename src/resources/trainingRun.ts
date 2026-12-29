import type { Controller } from '@data-client/react';
import { useQuery } from '@data-client/react';
import { Entity } from '@data-client/rest';

import { explainLoadFailure, NewVersionError } from '@/files/newVersion';
import { maiaNetwork } from '@/maia/models';
import { tuneNetwork } from '@/maia/tuning/tuner';
import { habitRating } from '@/profile/habits';
import { hasAccount, type PersonId, personKey } from '@/profile/person';
import type { ProfileId } from '@/profile/profile';
import { planTraining, type Trained } from '@/profile/training';

import type { PersonProfile } from './profiles';
import { getTraining, keepTraining, NoRoomError, trainedNetwork } from './training';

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
 * Trains a network on `person`'s games, or `trained`, the one there is, further
 * on those it hasn't learned from (`planTraining`), and saves it: in the
 * background, whatever screen shows, for as long as the app runs. `TrainingRun`
 * tells how it goes. `trained` is what the learner saw as they asked: looked up
 * here instead, one that was forgotten since would be trained anew.
 */
export async function trainOn(
  ctrl: Controller,
  person: PersonProfile,
  trained: Trained | undefined,
) {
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
    const plan = planTraining(person.accounts, habitRating(person), trained);
    const { from, rating, tuning } = plan;
    const file = await (from ? trainedNetwork(from) : maiaNetwork(rating)).read();
    let shown = 0;
    const onProgress = (done: number) => {
      const percent = Math.floor(done * 100);
      if (percent > shown) report({ percent: (shown = percent) });
    };
    await keepTraining(
      plan,
      // As large as what comes of it.
      file,
      () => tuneNetwork({ ...tuning, network: file }, onProgress, stop.signal),
      stop.signal,
    );
    await ctrl.expireAll(getTraining);
    // Known before the run ends, or a press right after it would train anew.
    await ctrl.fetch(getTraining, person);
    report({});
  } catch (error) {
    if (stop.signal.aborted) {
      report({});
    } else {
      console.error(error);
      report({ failure: await failureOf(error) });
    }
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
