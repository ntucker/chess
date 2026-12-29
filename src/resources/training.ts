import type { Controller } from '@data-client/react';
import { useQuery } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';

import { clearStorage, readStorage, storageKey, storedKeys, writeStorage } from '@/context/storage';
import { explainLoadFailure, NewVersionError } from '@/files/newVersion';
import { readSavedFile, removeSavedFile, savedFiles, writeSavedFile } from '@/files/savedFile';
import type { Uci } from '@/lesson/lesson';
import { networkExpects } from '@/maia/engine';
import { maiaNetwork, type NetworkSource } from '@/maia/models';
import { tuneNetwork } from '@/maia/tuning/tuner';
import { habitRating } from '@/profile/habits';
import { accountsOf, hasAccount, type PersonId, personKey } from '@/profile/person';
import { type ProfileId, profileKey } from '@/profile/profile';
import { parseTrained, planTraining, type Trained, trainedText } from '@/profile/training';

import type { PersonProfile } from './profiles';
import { changingProfiles, savedProfile } from './savedProfile';
import { StorageSync } from './storageSync';

/**
 * Where what is known of each trained network is kept (`trainedText`), by the
 * network's name, which its weights are a file under (src/files/savedFile.ts).
 * A file without one is left over; without its file, one counts for nothing.
 */
const TRAININGS = storageKey('training/');

const savedTrainings = (): readonly Trained[] =>
  storedKeys(TRAININGS).flatMap((key) => parseTrained(readStorage(key) ?? '') ?? []);

/**
 * What is trained on a person: a network that learned from accounts of
 * theirs alone. So it stays theirs as they get another account, whose games
 * are then new to it, and rests while an account it learned from is split off.
 */
export class Training extends Entity {
  readonly person: string = '';
  readonly trained: Trained | undefined = undefined;

  pk() {
    return this.person;
  }

  static key = 'Training';
}

/** A person's `Training`, as the device has it. */
export const getTraining = new Endpoint(
  async (person: PersonId) => {
    const theirs = new Set(accountsOf(person).map(profileKey));
    const files = new Set(await savedFiles());
    const trained = savedTrainings().find(
      ({ accounts, network }) =>
        accounts.every((account) => theirs.has(profileKey(account))) && files.has(network),
    );
    return { person: personKey(person), trained };
  },
  {
    schema: Training,
    name: 'getTraining',
    key: (person: PersonId) => `getTraining ${personKey(person)}`,
    dataExpiryLength: Infinity,
  },
);

/** The network kept under the name `network`. */
const networkOf = (network: string): NetworkSource => ({
  id: network,
  read: async () => {
    const file = await readSavedFile(network);
    if (!file) throw new Error(`The trained network ${network} is gone`);
    return file;
  },
});

/** What names one of a trained network's estimates: the network, and the moves played so far, joined by spaces. */
type TrainedKey = Pick<TrainedEstimate, 'network' | 'moves'>;

/** The estimate of the network of `trained` after `line` (UCI, from the starting position). */
export const trainedKey = ({ network }: Trained, line: readonly Uci[]): TrainedKey => ({
  network,
  moves: line.join(' '),
});

/** How likely a trained network finds each legal move after `moves` for the person it learned from, adding up to 1. */
export class TrainedEstimate extends Entity {
  readonly network: string = '';
  readonly moves: string = '';
  readonly shares: Readonly<Record<Uci, number>> = {};

  pk() {
    return `${this.network} ${this.moves}`;
  }

  static key = 'TrainedEstimate';
}

/** A trained network's estimate (`TrainedEstimate`), as `getMaiaShares` has Maia's. */
export const getTrainedShares = new Endpoint(
  async ({ network, moves }: TrainedKey) => {
    const line = moves ? moves.split(' ') : [];
    const { shares } = await networkExpects(networkOf(network), line);
    return { network, moves, shares };
  },
  { name: 'getTrainedShares', schema: TrainedEstimate, dataExpiryLength: Infinity },
);

/** The training that runs, one at a time, or why the last one failed. Kept while the app runs. */
export class TrainingRun extends Entity {
  readonly id: string = '';
  /** Who is trained (`personKey`). */
  readonly person: string = '';
  /** How much is done, in whole percent; undefined when it isn't running. */
  readonly percent: number | undefined = undefined;
  /** Whether it failed; `outdated` when a newer build of the web app replaced the files it needs. */
  readonly failure: 'failed' | 'outdated' | undefined = undefined;

  /** Whether it was, or is, `person` who is trained. */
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
 * Trains a network on `person`'s games, or the one there is further on the
 * games since (`planTraining`), and saves it: in the background, whatever
 * screen shows, for as long as the app runs. `TrainingRun` tells how it goes.
 */
export async function trainOn(ctrl: Controller, person: PersonProfile) {
  if (running) return;
  const stop = new AbortController();
  running = { person, stop };
  const report = (run: Partial<TrainingRun>) =>
    ctrl.set(TrainingRun, RUN, {
      ...RUN,
      person: personKey(person),
      percent: undefined,
      failure: undefined,
      ...run,
    });
  report({ percent: 0 });
  try {
    const { trained } = await getTraining(person);
    const { from, rating, tuning, games, accounts } = planTraining(
      person.accounts,
      habitRating(person),
      trained,
    );
    let shown = 0;
    const network = await (from ? networkOf(from.network) : maiaNetwork(rating)).read();
    const tuned = await tuneNetwork(
      { ...tuning, network },
      (done) => {
        const percent = Math.floor(done * 100);
        if (percent > shown) report({ percent: (shown = percent) });
      },
      stop.signal,
    );
    await save({ network: `trained-${Date.now()}`, rating, games, accounts }, tuned);
    await ctrl.expireAll(getTraining);
    report({});
  } catch (error) {
    if (stop.signal.aborted) return report({});
    console.error(error);
    const isOutdated = (await explainLoadFailure(error)) instanceof NewVersionError;
    report({ failure: isOutdated ? 'outdated' : 'failed' });
  } finally {
    running = undefined;
  }
}

/** Stops the training that runs: what it learned is lost. */
export const stopTraining = () => running?.stop.abort();

/**
 * Keeps a network in the place of any other trained on an account of its own,
 * or throws, as when one of them was removed meanwhile. In `changingProfiles`' turn, so
 * that no other tab removes one, or takes the file for a leftover.
 */
const save = (trained: Trained, file: ArrayBuffer) =>
  changingProfiles(async () => {
    if (!trained.accounts.every((account) => savedProfile(account))) {
      throw new Error('Removed while it was trained on');
    }
    await writeSavedFile(trained.network, file);
    writeStorage(`${TRAININGS}${trained.network}`, trainedText(trained));
    const isNew = ({ network }: Trained) => network === trained.network;
    // A full device keeps it for this visit only: not enough for its file.
    const isKept = savedTrainings().some(isNew);
    if (isKept)
      clearTrainings(
        (one) => !isNew(one) && trained.accounts.some((account) => learnedFrom(one, account)),
      );
    await removeLeftovers();
    if (!isKept) throw new Error('No room to keep what was trained');
  });

/** Forgets what was trained on `account`, whose games go: whoever calls it has `changingProfiles`' turn. */
export async function forgetTraining(account: ProfileId) {
  if (running && hasAccount(account)(running.person)) stopTraining();
  clearTrainings((trained) => learnedFrom(trained, account));
  await removeLeftovers();
}

const learnedFrom = ({ accounts }: Trained, account: ProfileId) =>
  accounts.some((one) => profileKey(one) === profileKey(account));

function clearTrainings(which: (trained: Trained) => boolean) {
  for (const { network } of savedTrainings().filter(which)) clearStorage(`${TRAININGS}${network}`);
}

/** Takes the files of networks nothing is known of any more off the device. */
async function removeLeftovers() {
  const known = new Set(savedTrainings().map(({ network }) => network));
  const leftover = (await savedFiles()).filter((name) => !known.has(name));
  await Promise.all(leftover.map(removeSavedFile));
}

/** Takes in what another tab trained or forgot. */
export class TrainingSync extends StorageSync {
  constructor() {
    super(TRAININGS, (controller) => void controller.expireAll(getTraining));
  }
}
