import { type Controller, useDLE } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';

import { clearStorage, readStorage, storageKey, storedKeys, writeStorage } from '@/context/storage';
import { readSavedFile, removeSavedFile, savedFiles, writeSavedFile } from '@/files/savedFile';
import type { Uci } from '@/lesson/lesson';
import { networkExpects } from '@/maia/engine';
import type { NetworkSource } from '@/maia/models';
import { accountsOf, hasAccount, type PersonId, personKey } from '@/profile/person';
import { pretrainedTraining } from '@/profile/pretrained';
import { type ProfileId, profileKey } from '@/profile/profile';
import {
  parseTrained,
  type Trained,
  trainedText,
  TRAINING_VERSION,
  type TrainingPlan,
} from '@/profile/training';

import { KeptEntity } from './keptEntity';
import { savedPlayer } from './savedPlayers';
import { changingProfiles, savedProfile } from './savedProfile';
import { StorageSync } from './storageSync';

/**
 * Where what is known of each trained network is kept (`trainedText`), by the
 * network's name, which its weights are a file under (src/files/savedFile.ts).
 * A file without one is left over; without its file, one counts for nothing.
 */
const TRAININGS = storageKey('training/');

/** Where the network being trained holds its place (`keepTraining`), as it will be known: it counts for nothing yet. */
const HELD = storageKey('training-held/');

const savedTrained = (under: string): readonly Trained[] =>
  storedKeys(under).flatMap((key) => parseTrained(readStorage(key) ?? '') ?? []);

/**
 * What is trained on a person: a network that learned from accounts of
 * theirs alone. So it stays theirs as they get another account, whose games
 * are then new to it, and rests while an account it learned from is split off.
 */
export class Training extends KeptEntity {
  readonly person: string = '';
  readonly trained: Trained | undefined = undefined;

  pk() {
    return this.person;
  }

  static key = 'Training';
}

/** A person's `Training`, as the device has it: for one downloaded already trained, the network that came with them. */
export const getTraining = new Endpoint(
  async (person: PersonId) => {
    const player = await savedPlayer(person);
    if (player) return { person: personKey(person), trained: pretrainedTraining(player) };
    const files = new Set(await savedFiles());
    // Of two joined people, both may have one.
    const [trained] = savedTrained(TRAININGS)
      .filter(
        ({ accounts, network }) =>
          accounts.every((account) => hasAccount(account)(person)) && files.has(network),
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

/** The network trained on `person`, if there is one and the device has been asked. */
export const useTrained = (person: PersonId | undefined): Trained | undefined =>
  useDLE(getTraining, person ?? null).data?.trained;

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
export class NoRoomError extends Error {
  constructor(cause?: unknown) {
    super('No room to keep what is trained', { cause });
  }
}

/** What the name of each trained network starts with, which tells their files from others. */
const NAME_START = 'trained-';

/**
 * Keeps the network that `train` makes as `plan` says, in the place of any other
 * trained on an account of its own. It goes through only while what it was
 * planned from stays as it is: it holds a place on the device from before it
 * trains, and whatever forgets, replaces or removes what is trained on them, or
 * their games, in any tab, takes that place away. It then rejects, as it does
 * once `signal` is aborted, and leaves nothing. With the place comes its room,
 * for a file as large as `like`, so a device without any says so
 * (`NoRoomError`) before minutes of work, not after. One at a time: the next
 * takes the place.
 */
export async function keepTraining(
  { replaces, rating, games, accounts }: TrainingPlan,
  like: ArrayBuffer,
  train: () => Promise<ArrayBuffer>,
  signal: AbortSignal,
) {
  // Two tabs can start in the same millisecond.
  const network = `${NAME_START}${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const trained: Trained = { network, version: TRAINING_VERSION, rating, games, accounts };
  const isThis = isNetwork(trained);
  try {
    await changingProfiles(async () => {
      const isKept = !replaces || savedTrained(TRAININGS).some(isNetwork(replaces));
      if (signal.aborted || !isKept || !accounts.every(savedProfile)) {
        throw new Error('Stopped, or gone before it was trained on');
      }
      // Left by an app that closed while it trained, or another tab's. First, for its room.
      clearTrained(HELD, () => true);
      await clearLeftovers();
      await keepFile(network, like);
      keepTrained(HELD, trained);
    });
    const file = await train();
    await changingProfiles(async () => {
      if (!savedTrained(HELD).some(isThis)) throw new Error('Its place was taken meanwhile');
      await keepFile(network, file);
      if (signal.aborted) throw new Error('Stopped');
      clearTrained(HELD, isThis);
      keepTrained(TRAININGS, trained);
      clearTrained(TRAININGS, (one) => !isThis(one) && accounts.some(learnedFrom(one)));
    });
  } finally {
    await changingProfiles(async () => {
      clearTrained(HELD, isThis);
      await clearLeftovers();
    });
  }
}

const isNetwork =
  ({ network }: Trained) =>
  (one: Trained) =>
    one.network === network;

const keepFile = (network: string, file: ArrayBuffer) =>
  writeSavedFile(network, file).catch((cause: unknown) => {
    throw new NoRoomError(cause);
  });

function keepTrained(under: string, trained: Trained) {
  const key = under + trained.network;
  writeStorage(key, trainedText(trained));
  if (storedKeys(key).length) return;
  // Only this visit has it, which isn't enough for a file that stays.
  clearStorage(key);
  throw new NoRoomError();
}

/** Forgets all that learned from `person`'s games, so their moves are guessed from positions like theirs again. */
export async function forgetTraining(ctrl: Controller, person: PersonId) {
  await changingProfiles(() => forgetTrainingsOn(accountsOf(person)));
  await ctrl.expireAll(getTraining);
}

/** Forgets what learned from any of `accounts`: whoever calls it has `changingProfiles`' turn. */
export async function forgetTrainingsOn(accounts: readonly ProfileId[]) {
  for (const under of [TRAININGS, HELD]) {
    clearTrained(under, (trained) => accounts.some(learnedFrom(trained)));
  }
  await clearLeftovers();
}

const learnedFrom =
  ({ accounts }: Trained) =>
  (account: ProfileId) =>
    accounts.some((one) => profileKey(one) === profileKey(account));

function clearTrained(under: string, which: (trained: Trained) => boolean) {
  for (const { network } of savedTrained(under).filter(which)) clearStorage(under + network);
}

/**
 * Takes the files of networks nothing is known of any more off the device. They
 * count for nothing, so one that doesn't go is left for the next time, and
 * what it is left over from is done all the same.
 */
async function clearLeftovers() {
  const known = new Set([TRAININGS, HELD].flatMap(savedTrained).map(({ network }) => network));
  try {
    const leftover = (await savedFiles()).filter(
      (name) => name.startsWith(NAME_START) && !known.has(name),
    );
    await Promise.all(leftover.map(removeSavedFile));
  } catch (error) {
    console.error(error);
  }
}

/** Takes in what another tab trained or forgot. */
export class TrainingSync extends StorageSync {
  constructor() {
    super(TRAININGS, (controller) => void controller.expireAll(getTraining));
  }
}
