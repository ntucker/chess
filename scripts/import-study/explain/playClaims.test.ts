import { describe, expect, it } from '@jest/globals';

import { positionKey } from '@/game/replay';
import { positionAfter, uci } from '@/lesson/lesson.fixture';
import { RATING_BANDS } from '@/lichess/explorer';

import type { ExplorerAnswer } from '../popularity';
import {
  misstatesPlay,
  placedClaims,
  playClaims,
  playCounts,
  type NotePlace,
  type PlayCounts,
} from './playClaims';

describe('playClaims', () => {
  it.each([
    ['The most common reply: your knight hits e4.', [{ rank: 1 }]],
    ['This is the second most popular reply.', [{ rank: 2 }]],
    ['The usual retreat: the bishop steps out of the way.', [{ rank: 1 }]],
    ['White plays this most often.', [{ rank: 1 }]],
    ['Nf3 is the third most common move.', [{ rank: 3, san: 'Nf3' }]],
    ['3.Nf3 is the most common move.', [{ rank: 1, san: 'Nf3' }]],
    ['Black most often plays g5; against d6 you can take the center.', [{ rank: 1, san: 'g5' }]],
    ['The second most common reply, Qh4, is where the fun begins.', [{ rank: 2, san: 'Qh4' }]],
    ["White's usual reply is Be2.", [{ rank: 1, san: 'Be2', by: 'white' }]],
    ["Black's most common reply hits e4.", [{ rank: 1, by: 'black' }]],
    [
      'You threaten d5, so Black usually blocks with d6 first.',
      [{ rank: 1, san: 'd6', by: 'black' }],
    ],
    // The move after "after" is played already.
    ['The most common move after Nf6: it hits e4.', [{ rank: 1 }]],
    ['The most common reply after 1.e4 c5 is Nf3.', [{ rank: 1, san: 'Nf3' }]],
    // The comma opens another clause, so d5 is no name for the most common move.
    ['c5 is most common, d5 is calmer.', [{ rank: 1, san: 'c5' }]],
  ])('reads "%s"', (text, claims) => {
    expect(playClaims(text)).toEqual(claims);
  });

  it.each([
    'The most common move at master level is Nf3.',
    'This is the most common mistake here.',
    'White has the most popular replies covered.',
    'You usually play h3 first.',
    'Most often you retreat the knight.',
    'Black usually takes your knight first.',
    'Black usually goes for Nf6, g6 and Bg7.',
    'This is less sharp than the usual move.',
    'You can take, but blocking with the bishop is the most popular.',
    'The usual setup is solid.',
    'The most active square for your bishop is c4.',
  ])('reads no claim it could check in "%s"', (text) => {
    expect(playClaims(text)).toEqual([]);
  });
});

describe('misstatesPlay', () => {
  const start = positionAfter();
  const E4 = uci('e4');
  const D4 = uci('d4');
  const NF3 = uci('Nf3');
  /** A note on 1.d4, played less than 1.e4 and more than 1.Nf3. */
  const onD4: NotePlace = { pos: start, uci: D4 };
  const games = (e4: number, d4: number, nf3 = 100): ExplorerAnswer => ({
    counts: { [E4]: e4, [D4]: d4, [NF3]: nf3 },
    total: e4 + d4 + nf3,
  });
  const at = (pos: NotePlace['pos'], answers: readonly ExplorerAnswer[]): PlayCounts =>
    new Map([[positionKey(pos), answers]]);
  const everyBand = (answer: ExplorerAnswer) =>
    at(
      start,
      RATING_BANDS.map(() => answer),
    );
  const usual = everyBand(games(600, 300));
  const misstates = (text: string, place: NotePlace, counts: PlayCounts) =>
    misstatesPlay(placedClaims(text, place), counts);

  it('holds a claim against the counts, for the note’s own move and a named one', () => {
    expect(misstates('The most common move.', onD4, usual)).toBe(true);
    expect(misstates('The second most common move.', onD4, usual)).toBe(false);
    expect(misstates('White usually plays Nf3.', onD4, usual)).toBe(true);
    expect(misstates('White usually plays e4.', onD4, usual)).toBe(false);
  });

  it('takes moves with nearly as many games for tied', () => {
    expect(misstates('The most common move.', onD4, everyBand(games(500, 470)))).toBe(false);
    expect(misstates('The second most common move.', onD4, everyBand(games(470, 500)))).toBe(false);
    expect(misstates('The most common move.', onD4, everyBand(games(500, 400)))).toBe(true);
  });

  it('reads a square as the note’s own move there, not as the pawn move', () => {
    const bishop = positionAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6');
    const [BA4, BXC6, A4] = ['b5a4', 'b5c6', 'a2a4'];
    const text = 'Retreating to a4 is the most common choice.';
    const played = (counts: ExplorerAnswer['counts']) =>
      at(
        bishop,
        RATING_BANDS.map(() => ({ counts, total: 1000 })),
      );
    const place = { pos: bishop, uci: BA4 };
    expect(misstates(text, place, played({ [BA4]: 700, [BXC6]: 290, [A4]: 10 }))).toBe(false);
    expect(misstates(text, place, played({ [BA4]: 290, [BXC6]: 700, [A4]: 10 }))).toBe(true);
  });

  it('reads a knight move written without its file as the note’s own', () => {
    const knights = positionAfter('e4', 'e5', 'Nc3', 'Nc6');
    expect(placedClaims('Ne2 is the most common move.', { pos: knights, uci: 'g1e2' })).toEqual([
      { rank: 1, readings: [{ pos: knights, uci: 'g1e2' }] },
    ]);
  });

  it('reads a move only for the side the note says plays it', () => {
    // d5 could be Black's reply, and White can't play it here.
    const [{ readings }] = placedClaims("Black's most common reply is d5.", onD4);
    expect(readings).toMatchObject([{ uci: 'd7d5' }]);
    expect(placedClaims("White's most common reply is d5.", onD4)[0].readings).toEqual([]);
    expect(placedClaims("Black's most common reply.", onD4)[0].readings).toEqual([]);
  });

  it('asks for most rating bands to disagree', () => {
    const wrongIn = (bands: number) =>
      at(
        start,
        RATING_BANDS.map((_, band) => (band < bands ? games(600, 300) : games(300, 600))),
      );
    const half = Math.floor(RATING_BANDS.length / 2);
    expect(misstates('The most common move.', onD4, wrongIn(half))).toBe(false);
    expect(misstates('The most common move.', onD4, wrongIn(half + 1))).toBe(true);
  });

  it('judges nothing where too few games are counted, or its move can’t be played', () => {
    expect(misstates('The most common move.', onD4, everyBand(games(6, 3, 0)))).toBeUndefined();
    expect(misstates('White usually plays Qh5.', onD4, usual)).toBeUndefined();
  });

  it('asks for the counts only of positions a claim reads', async () => {
    const asked: string[] = [];
    await playCounts(placedClaims('The most common move.', onD4), async (key) => {
      asked.push(key);
      return games(1, 1);
    });
    expect(new Set(asked)).toEqual(new Set([positionKey(start)]));
  });
});
