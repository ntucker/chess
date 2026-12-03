import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { Controller, NetworkManager } from '@data-client/react';
import { initialState, prepareStore } from '@data-client/react/redux';

import { uciLine } from '@/lesson/lesson.fixture';
import { type SavedSetup, savedSetupsText, savedKey } from '@/opportunity/saved';

import {
  getSavedSetups,
  keepMeasure,
  saveSetup,
  SavedSetupsSync,
  unsaveSetup,
} from './savedSetups';

/** 2...Nc6, where 3.Nxe5? Nxe5 gives a piece away. */
const NXE5 = uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Nxe5', 'Nxe5');
const SETUP: SavedSetup = {
  line: NXE5.slice(0, 4),
  source: { from: 'maia', rating: 1500 },
  reach: 0.4,
  trapped: 0.05,
  gain: 0.5,
  lines: [{ uci: NXE5[4], share: 0.05, cost: 0.3 }],
  measured: false,
};
/** 2...d6, where 3.Nxe5? dxe5 does too. */
const OTHER: SavedSetup = {
  ...SETUP,
  line: uciLine('e4', 'e5', 'Nf3', 'd6'),
  lines: [{ uci: NXE5[4], share: 0.05, cost: 0.3 }],
};

const stored = () => localStorage.getItem('finds');

/** A store as the app's DataProvider makes it, with saved set-ups kept in sync across tabs. */
const syncs: SavedSetupsSync[] = [];
function newStore() {
  const sync = new SavedSetupsSync();
  syncs.push(sync);
  const { controller } = prepareStore(initialState, () => [sync, new NetworkManager()], Controller);
  sync.init();
  const shown = () =>
    controller.getResponse(getSavedSetups, controller.getState()).data?.lessons.stafford;
  return { controller, shown };
}

/** Once `fetching` resolves and the store has taken in its answer, a moment after. */
const settled = async (fetching: Promise<unknown>) => {
  await fetching;
  await new Promise((resolve) => setTimeout(resolve));
};

beforeEach(() => localStorage.clear());
afterEach(() => syncs.splice(0).forEach((sync) => sync.cleanup()));

describe('saved set-ups on the device', () => {
  it('saves a set-up and forgets it again, showing each wherever they are read', async () => {
    const { controller, shown } = newStore();
    await controller.fetch(getSavedSetups);
    expect(shown()).toBeUndefined();
    await settled(controller.fetch(saveSetup, { lesson: 'stafford', setup: SETUP }));
    expect(shown()).toEqual([SETUP]);
    expect(stored()).toBe(savedSetupsText({ stafford: [SETUP] }));
    await settled(controller.fetch(unsaveSetup, { lesson: 'stafford', key: savedKey(SETUP) }));
    expect(shown()).toBeUndefined();
    expect(stored()).toBe(savedSetupsText({}));
  });

  it('keeps a measure in place of the set-up saved unmeasured, and never brings a forgotten one back', async () => {
    const { controller, shown } = newStore();
    await controller.fetch(getSavedSetups);
    const measured: SavedSetup = { ...SETUP, gain: 0.6, measured: true };
    await controller.fetch(keepMeasure, { lesson: 'stafford', measured });
    expect(stored()).toBe(savedSetupsText({}));
    await controller.fetch(saveSetup, { lesson: 'stafford', setup: SETUP });
    await settled(controller.fetch(keepMeasure, { lesson: 'stafford', measured }));
    expect(shown()).toEqual([measured]);
  });

  it('keeps the set-ups another tab saved since this one read them', async () => {
    const { controller } = newStore();
    await controller.fetch(getSavedSetups);
    localStorage.setItem('finds', savedSetupsText({ stafford: [OTHER] }));
    await controller.fetch(saveSetup, { lesson: 'stafford', setup: SETUP });
    expect(stored()).toBe(savedSetupsText({ stafford: [OTHER, SETUP] }));
  });

  it('shows what another tab saves', async () => {
    const { controller, shown } = newStore();
    await controller.fetch(getSavedSetups);
    localStorage.setItem('finds', savedSetupsText({ stafford: [SETUP] }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'finds' }));
    expect(shown()).toEqual([SETUP]);
  });
});
