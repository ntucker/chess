import { afterEach, describe, expect, it, jest } from '@jest/globals';

import type { NetworkViewRef } from './NetworkView';
import type { NetworkSource } from './models';
import { networkEvents, runNetwork } from './runNetwork';

const network = (id: string): NetworkSource => ({
  id,
  read: async () => Uint8Array.from([1, 2]).buffer,
});
const view = () => ({
  load: jest.fn<NetworkViewRef['load']>(),
  read: jest.fn<NetworkViewRef['read']>(),
});
const READING = { move: 'e2e4', shares: { e2e4: 1 }, fingerprint: [1, -2] };
/** Lets a network's file be read. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

afterEach(() => networkEvents.failed('The test ended'));

describe('runNetwork', () => {
  it('waits for the web view, sends it each network once, and gives its answers', async () => {
    const page = view();
    const first = runNetwork(network('a'), []);
    networkEvents.started(page);
    const second = runNetwork(network('a'), ['e2e4']);
    await settled();
    expect(page.load.mock.calls).toEqual([['a', 'AQI=']]);
    const [[firstId], [secondId]] = page.read.mock.calls;
    expect(page.read.mock.calls).toEqual([
      [firstId, 'a', []],
      [secondId, 'a', ['e2e4']],
    ]);
    networkEvents.unread(secondId, 'Illegal move');
    networkEvents.read(firstId, READING);
    await expect(first).resolves.toEqual({ ...READING, fingerprint: Float32Array.from([1, -2]) });
    await expect(second).rejects.toThrow('Illegal move');
  });

  it('asks the next web view when Android stopped the one it asked', async () => {
    const [stopped, next] = [view(), view()];
    networkEvents.started(stopped);
    const reading = runNetwork(network('a'), []);
    await settled();
    networkEvents.gone();
    networkEvents.started(next);
    await settled();
    expect(next.load).toHaveBeenCalledTimes(1);
    networkEvents.read(next.read.mock.calls[0][0], READING);
    await expect(reading).resolves.toMatchObject({ move: 'e2e4' });
  });

  it('fails what waits when the worker fails, and a network whose file is gone', async () => {
    const waiting = runNetwork(network('a'), []);
    networkEvents.failed('No WebAssembly');
    await expect(waiting).rejects.toThrow('No WebAssembly');
    networkEvents.started(view());
    const gone = { id: 'gone', read: () => Promise.reject(new Error('No such file')) };
    await expect(runNetwork(gone, [])).rejects.toThrow('No such file');
  });
});
