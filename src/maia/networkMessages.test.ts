import { expect, it } from '@jest/globals';

import { packRequest, packResponse, unpackRequest, unpackResponse } from './networkMessages';

/** As the web view's bridge carries it. */
const sent = <T>(message: T): T => JSON.parse(JSON.stringify(message)) as T;

it("carries the worker's messages between the app and the web view", () => {
  const load = { id: 1, network: 'a', file: Uint8Array.from([0, 1, 255]).buffer };
  const ask = { id: 2, network: 'a', line: ['e2e4'] };
  for (const request of [load, ask])
    expect(unpackRequest(sent(packRequest(request)))).toEqual(request);
  const reading = {
    move: 'e2e4',
    shares: { e2e4: 1 },
    fingerprint: Float32Array.from([0.1, -120.5]),
  };
  for (const response of [
    { id: 1, loaded: true } as const,
    { id: 2, reading },
    { id: 3, error: 'No' },
  ])
    expect(unpackResponse(sent(packResponse(response)))).toEqual(response);
});
