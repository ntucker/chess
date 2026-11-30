import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SharePayload } from 'expo-sharing';

import { redirectSystemPath } from '@/app/+native-intent';

let mockPayloads: SharePayload[] = [];
jest.mock('expo-sharing', () => ({ getSharedPayloads: () => mockPayloads }));

const SHARE = 'io.github.ntucker.openingnight://expo-sharing';

const text = (value: string): SharePayload => ({
  value,
  shareType: 'text',
  mimeType: 'text/plain',
});

describe('a game shared from another app', () => {
  beforeEach(() => {
    mockPayloads = [];
  });

  it('opens Import with the shared text in its box, at a start and while the app runs', () => {
    const message = 'Check out this game: https://www.chess.com/game/live/123456789';
    for (const initial of [true, false]) {
      mockPayloads = [text(message)];
      expect(redirectSystemPath({ path: SHARE, initial })).toBe(
        `/import?text=${encodeURIComponent(message)}`,
      );
    }
  });

  it('opens the same page each time the router asks for the same address', () => {
    mockPayloads = [text('https://lichess.org/abcdefgh')];
    const first = redirectSystemPath({ path: SHARE, initial: false });
    expect(redirectSystemPath({ path: SHARE, initial: false })).toBe(first);
  });

  it('opens an empty Import when the share holds no text', () => {
    expect(redirectSystemPath({ path: SHARE, initial: true })).toBe('/import');
  });

  it('keeps a PGN whole, with the characters an address treats as its own', () => {
    const pgn = '[Event "Casual"]\n\n1. e4 e5 2. Nf3+ Nc6 #1 & ? 1-0';
    mockPayloads = [text(pgn)];
    const href = redirectSystemPath({ path: `${SHARE}/`, initial: true });
    expect(new URL(href!, 'https://x').searchParams.get('text')).toBe(pgn);
  });

  it('leaves other addresses alone', () => {
    mockPayloads = [text('https://lichess.org/abcdefgh')];
    const other = 'io.github.ntucker.openingnight://openings/expo-sharing';
    expect(redirectSystemPath({ path: other, initial: false })).toBe(other);
  });
});
