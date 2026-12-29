import type { Controller } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';

import { clearStorage, readStorage, storageKey, storedKeys, writeStorage } from '@/context/storage';
import { readSavedFile, removeSavedFile, savedFiles, writeSavedFile } from '@/files/savedFile';
import type { Uci } from '@/lesson/lesson';
import { networkExpects } from '@/maia/engine';
import type { NetworkSource } from '@/maia/models';
import { accountsOf, type PersonId, personKey } from '@/profile/person';
import { type ProfileId, profileKey } from '@/profile/profile';
import { parseTrained, type Trained, trainedText } from '@/profile/training';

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
    // Of two joined people, both may have one.
    const [trained] = savedTrainings()
      .filter(
        ({ accounts, network }) =>
          accounts.every((account) => theirs.has(profileKey(account))) && files.has(network),
      )
      .sort((a, b) => b.games - a.games);
    return { person: personKey(person), trained };
  },
  {
    schema: Training,
    name: 'getTraining',
    key: (person: PersonId) => `getTraining ${personKey(person)}`,
    dataExpiryLength: Infinity,
  },
);

/** The network that `trained` tells of. */
export const trainedNetwork = ({ network }: Pick<Trained, 'network'>): NetworkSource => ({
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
    const { shares } = await networkExpects(trainedNetwork({ network }), line);
    return { network, moves, shares };
  },
  { name: 'getTrainedShares', schema: TrainedEstimate, dataExpiryLength: Infinity },
);

/** The device has no room for a trained network, or the browser keeps no files for the app, as in a private window. */
export class NoRoomError extends Error {}

/** What the name of each trained network starts with, which tells their files from others. */
const NAME_START = 'trained-';

/**
 * Names a network about to be trained, and holds its room with a file of its
 * size, `like`: a device without any says so (`NoRoomError`) before minutes
 * of work, not after. It is held loosely: what clears another training meanwhile
 * takes this file too, and `saveTraining` writes it again.
 */
export async function holdTraining(like: ArrayBuffer): Promise<string> {
  const network = `${NAME_START}${Date.now()}`;
  await changingProfiles(() => keepFile(network, like));
  return network;
}

const keepFile = (network: string, file: ArrayBuffer) =>
  writeSavedFile(network, file).catch((cause: unknown) => {
    throw new NoRoomError('No room to keep what is trained', { cause });
  });

/**
 * Keeps a network in the place of any other trained on an account of its own,
 * or throws, as when one of them was removed meanwhile. In `changingProfiles`'
 * turn, so that no other tab removes one, or takes the file for a leftover.
 */
export const saveTraining = (trained: Trained, file: ArrayBuffer) =>
  changingProfiles(async () => {
    if (!trained.accounts.every((account) => savedProfile(account))) {
      throw new Error('Removed while it was trained on');
    }
    await keepFile(trained.network, file);
    writeStorage(`${TRAININGS}${trained.network}`, trainedText(trained));
    const isNew = ({ network }: Trained) => network === trained.network;
    // A full device keeps it for this visit only: not enough for its file.
    if (!savedTrainings().some(isNew)) throw new NoRoomError('No room to keep what is trained');
    await clearTrainings(
      (one) => !isNew(one) && trained.accounts.some((account) => learnedFrom(one, account)),
    );
  });

/** Forgets `trained`, so its person's moves are guessed from positions like it again. */
export async function forgetTraining(ctrl: Controller, { network }: Trained) {
  await changingProfiles(() => clearTrainings((one) => one.network === network));
  await ctrl.expireAll(getTraining);
}

/** Forgets what was trained on `account`, whose games go: whoever calls it has `changingProfiles`' turn. */
export const forgetTrainingsOn = (account: ProfileId) =>
  clearTrainings((trained) => learnedFrom(trained, account));

/** Takes the files that trainings which came to nothing left off the device. */
export const sweepTrainings = () => changingProfiles(() => clearTrainings(() => false));

const learnedFrom = ({ accounts }: Trained, account: ProfileId) =>
  accounts.some((one) => profileKey(one) === profileKey(account));

/** Clears the trainings `which` picks, and the files of networks nothing is known of any more. */
async function clearTrainings(which: (trained: Trained) => boolean) {
  for (const { network } of savedTrainings().filter(which)) clearStorage(`${TRAININGS}${network}`);
  const known = new Set(savedTrainings().map(({ network }) => network));
  const leftover = (await savedFiles()).filter(
    (name) => name.startsWith(NAME_START) && !known.has(name),
  );
  await Promise.all(leftover.map(removeSavedFile));
}

/** Takes in what another tab trained or forgot. */
export class TrainingSync extends StorageSync {
  constructor() {
    super(TRAININGS, (controller) => void controller.expireAll(getTraining));
  }
}
