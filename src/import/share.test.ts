import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SharePayload } from 'expo-sharing';

import { redirectSystemPath } from '@/app/+native-intent';

let mockPayloads: SharePayload[] = [];
jest.mock('expo-sharing', () => ({ getSharedPayloads: () => mockPayloads }));

/** The files on the phone: their text by address; any other address can't be read. */
let mockFiles: Record<string, string> = {};
jest.mock('expo-file-system', () => ({
  File: class {
    constructor(private readonly mockUri: string) {}
    text() {
      const text = mockFiles[this.mockUri];
      return text === undefined ? Promise.reject(new Error('no file')) : Promise.resolve(text);
    }
  },
}));

const SHARE = 'io.github.ntucker.openingnight://expo-sharing';

const text = (value: string): SharePayload => ({
  value,
  shareType: 'text',
  mimeType: 'text/plain',
});

const file = (value: string, mimeType: string): SharePayload => ({
  value,
  shareType: 'file',
  mimeType,
});

/** The text an Import address puts in the box. */
const boxText = (href: string | null) => new URL(href!, 'https://x').searchParams.get('text');

const PGN = '[Event "Casual"]\n\n1. e4 e5 2. Nf3+ Nc6 #1 & ? 1-0';

describe('a game shared from another app', () => {
  beforeEach(() => {
    mockPayloads = [];
    mockFiles = {};
  });

  it('opens Import with the shared text in its box, at a start and while the app runs', async () => {
    const message = 'Check out this game: https://www.chess.com/game/live/123456789';
    for (const initial of [true, false]) {
      mockPayloads = [text(message)];
      await expect(redirectSystemPath({ path: SHARE, initial })).resolves.toBe(
        `/import?text=${encodeURIComponent(message)}`,
      );
    }
  });

  it('opens the same page each time the router asks for the same address', async () => {
    mockPayloads = [text('https://lichess.org/abcdefgh')];
    const first = await redirectSystemPath({ path: SHARE, initial: false });
    await expect(redirectSystemPath({ path: SHARE, initial: false })).resolves.toBe(first);
  });

  it('opens an empty Import when the share holds no text', async () => {
    await expect(redirectSystemPath({ path: SHARE, initial: true })).resolves.toBe('/import');
  });

  it('keeps a PGN whole, with the characters an address treats as its own', async () => {
    mockPayloads = [text(PGN)];
    const href = await redirectSystemPath({ path: `${SHARE}/`, initial: true });
    expect(boxText(href)).toBe(PGN);
  });

  it("opens Import with a shared file's text in its box, whatever type the app gave it", async () => {
    const uri = 'content://com.android.providers.downloads.documents/document/42';
    mockFiles = { [uri]: PGN };
    for (const type of ['application/x-chess-pgn', 'application/vnd.chess-pgn', 'text/plain']) {
      mockPayloads = [file(uri, type)];
      const href = await redirectSystemPath({ path: SHARE, initial: true });
      expect(boxText(href)).toBe(PGN);
    }
  });

  it('opens an empty Import when the shared file can no longer be read', async () => {
    mockPayloads = [file('content://gone/1', 'application/x-chess-pgn')];
    await expect(redirectSystemPath({ path: SHARE, initial: false })).resolves.toBe('/import');
  });

  it('leaves other addresses alone', () => {
    mockPayloads = [text('https://lichess.org/abcdefgh')];
    const other = 'io.github.ntucker.openingnight://openings/expo-sharing';
    expect(redirectSystemPath({ path: other, initial: false })).toBe(other);
  });
});
