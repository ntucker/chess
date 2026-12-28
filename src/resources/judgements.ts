import { useDLE } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';

import {
  isObject,
  parseStoredObject,
  readStorage,
  storageKey,
  writeStorage,
} from '@/context/storage';
import type { Judgement, RepeatedMove } from '@/profile/lookOut';

/** Where the judgements are kept. */
const KEY = storageKey('judgements');

/** How many are kept, about 60 characters each: a player of 500 games repeats some 150 moves. */
const MOST = 2000;

export type Judgements = Readonly<Record<RepeatedMove['id'], Judgement>>;

/**
 * What Stockfish made of the moves the learner repeats (`RepeatedMove.id`): a
 * minute or two of searches on a phone, which it takes only once.
 */
export class DeviceJudgements extends Entity {
  readonly moves: Judgements = {};

  pk() {
    return 'device';
  }

  static key = 'DeviceJudgements';
}

const isJudgement = (saved: unknown): saved is Judgement =>
  isObject(saved) &&
  typeof saved.before === 'number' &&
  typeof saved.loss === 'number' &&
  typeof saved.best === 'string';

const saved = (): Judgements =>
  Object.fromEntries(
    Object.entries(parseStoredObject(readStorage(KEY) ?? '')).filter(
      (entry): entry is [string, Judgement] => isJudgement(entry[1]),
    ),
  );

const getJudgements = new Endpoint(async () => ({ moves: saved() }), {
  schema: DeviceJudgements,
  name: 'getJudgements',
  dataExpiryLength: Infinity,
});

/** Keeps `judged` with the others, and forgets the oldest past `MOST`. */
export const keepJudgements = new Endpoint(
  async (judged: Judgements) => {
    const others = Object.entries(saved()).filter(([id]) => !(id in judged));
    const moves = Object.fromEntries([...others, ...Object.entries(judged)].slice(-MOST));
    writeStorage(KEY, JSON.stringify(moves));
    return { moves };
  },
  { schema: DeviceJudgements, sideEffect: true, name: 'keepJudgements' },
);

/** The judgements the device keeps; undefined until it answers. */
export const useJudgements = (): Judgements | undefined => useDLE(getJudgements).data?.moves;
