import { afterEach, describe, expect, it, jest } from '@jest/globals';

import type { PositionReading } from './maia';
import type { MaiaAnswer, MaiaRequest } from './maia.worker';
import type { NetworkSource } from './models';
import { networkEvents, runNetwork } from './runNetwork';

const FILE = new ArrayBuffer(2);
const network = (id: string): NetworkSource => ({ id, read: async () => FILE });
const READING: PositionReading = {
  move: 'e2e4',
  shares: { e2e4: 1 },
  fingerprint: Float32Array.from([1, -2]),
};

/** A web view that keeps what it's asked, and answers when told to. */
function page() {
  const asked: MaiaRequest[] = [];
  return { asked, post: (request: MaiaRequest) => void asked.push(request) };
}
const LOADED = { loaded: true } as const;
const answer = ({ id }: MaiaRequest, what: MaiaAnswer | { readonly error: string }) =>
  networkEvents.answered({ id, ...what });
/** Lets what was answered or read be taken in. */
const settled = () => new Promise((resolve) => setTimeout(resolve));

afterEach(() => networkEvents.failed('The test ended'));

describe('runNetwork', () => {
  it('waits for the web view, sends it each network once, and gives its answers', async () => {
    const { asked, post } = page();
    const first = runNetwork(network('a'), []);
    networkEvents.started(post);
    const second = runNetwork(network('a'), ['e2e4']);
    await settled();
    expect(asked).toEqual([{ id: expect.any(Number), network: 'a', file: FILE }]);
    answer(asked[0], LOADED);
    await settled();
    const [, one, two] = asked;
    expect([one, two]).toMatchObject([{ line: [] }, { line: ['e2e4'] }]);
    answer(two, { error: 'Illegal move' });
    answer(one, { reading: READING });
    await expect(first).resolves.toBe(READING);
    await expect(second).rejects.toThrow('Illegal move');
  });

  it('asks the next web view when Android stopped the one it asked', async () => {
    const [stopped, next] = [page(), page()];
    networkEvents.started(stopped.post);
    const reading = runNetwork(network('a'), []);
    await settled();
    networkEvents.gone();
    await settled();
    networkEvents.started(next.post);
    await settled();
    answer(next.asked[0], LOADED);
    await settled();
    answer(next.asked[1], { reading: READING });
    await expect(reading).resolves.toBe(READING);
  });

  it('fails what waits when the worker fails', async () => {
    const early = runNetwork(network('a'), []);
    networkEvents.failed('No WebAssembly');
    await expect(early).rejects.toThrow('No WebAssembly');
    networkEvents.started(page().post);
    const asked = runNetwork(network('a'), []);
    await settled();
    networkEvents.failed('Crashed');
    await expect(asked).rejects.toThrow('Crashed');
  });

  it("doesn't wait for a network's file once what it was for is gone", async () => {
    let arrives!: (file: ArrayBuffer) => void;
    const slow = new Promise<ArrayBuffer>((resolve) => (arrives = resolve));
    const read = jest.fn(network('a').read).mockReturnValueOnce(slow);
    const [stopped, next] = [page(), page()];
    networkEvents.started(stopped.post);
    const reading = runNetwork({ id: 'a', read }, []);
    await settled();
    networkEvents.gone();
    networkEvents.started(next.post);
    await settled();
    answer(next.asked[0], LOADED);
    await settled();
    answer(next.asked[1], { reading: READING });
    await expect(reading).resolves.toBe(READING);
    arrives(FILE);
    await settled();
    expect(stopped.asked).toEqual([]);

    read.mockReturnValueOnce(new Promise(() => {}));
    const failing = runNetwork({ id: 'b', read }, []);
    await settled();
    networkEvents.failed('Crashed');
    await expect(failing).rejects.toThrow('Crashed');
  });

  it('tries a network again that did not load', async () => {
    const { asked, post } = page();
    networkEvents.started(post);
    const read = jest.fn(network('a').read).mockRejectedValueOnce(new Error('No such file'));
    await expect(runNetwork({ id: 'a', read }, [])).rejects.toThrow('No such file');
    const damaged = runNetwork({ id: 'a', read }, []);
    await settled();
    answer(asked[0], { error: 'Not a network' });
    await expect(damaged).rejects.toThrow('Not a network');
    const again = runNetwork({ id: 'a', read }, []);
    await settled();
    answer(asked[1], LOADED);
    await settled();
    answer(asked[2], { reading: READING });
    await expect(again).resolves.toBe(READING);
    expect(read).toHaveBeenCalledTimes(3);
  });
});
