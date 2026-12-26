import { describe, expect, it } from '@jest/globals';

import { positionKey } from '@/game/replay';
import { positionAfter, uci } from '@/lesson/lesson.fixture';
import { RATING_BANDS } from '@/lichess/explorer';

import { played } from '../lessonWalk';
import type { ExplorerAnswer } from '../popularity';
import { misstatesPlay, playClaims, type ClaimPlaces } from './playClaims';

describe('playClaims', () => {
  it.each([
    ['The most common reply: your knight hits e4.', [{ rank: 1 }]],
    ['This is the second most popular reply.', [{ rank: 2 }]],
    ['Nf3 is the third most common move.', [{ rank: 3, san: 'Nf3' }]],
    ['Black most often plays g5; against d6 you can take the center.', [{ rank: 1, san: 'g5' }]],
    ['The second most common reply, Qh4, is where the fun begins.', [{ rank: 2, san: 'Qh4' }]],
    ["White's usual reply is Be2.", [{ rank: 1, san: 'Be2' }]],
    ['You threaten d5, so Black usually blocks with d6 first.', [{ rank: 1, san: 'd6' }]],
    // The move after "after" is played already.
    ['The most common move after Nf6: it hits e4.', [{ rank: 1 }]],
    // The comma opens another clause, so d5 is no name for the most common move.
    ['c5 is most common, d5 is calmer.', [{ rank: 1, san: 'c5' }]],
  ])('reads "%s"', (text, claims) => {
    expect(playClaims(text)).toEqual(claims);
  });

  it.each([
    'The most common move at master level is Nf3.',
    'This is the most common mistake here.',
    'White has the most popular replies covered.',
    'You usually castle short.',
    'Black usually takes your knight first.',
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
  const onD4: ClaimPlaces = {
    positions: [start, played(start, D4)],
    own: { pos: start, uci: D4 },
  };
  const usual: ExplorerAnswer = { counts: { [E4]: 600, [D4]: 300, [NF3]: 100 }, total: 1000 };
  const swapped: ExplorerAnswer = { counts: { [E4]: 300, [D4]: 600, [NF3]: 100 }, total: 1000 };
  const thin: ExplorerAnswer = { counts: { [E4]: 6, [D4]: 3 }, total: 9 };
  const counts = (answers: readonly ExplorerAnswer[]) => new Map([[positionKey(start), answers]]);
  const everyBand = counts(RATING_BANDS.map(() => usual));

  it('holds a claim against the counts, for the note’s own move and a named one', () => {
    expect(misstatesPlay('The most common move.', onD4, everyBand)).toBe(true);
    expect(misstatesPlay('The second most common move.', onD4, everyBand)).toBe(false);
    expect(misstatesPlay('White usually plays Nf3.', onD4, everyBand)).toBe(true);
    expect(misstatesPlay('White usually plays e4.', onD4, everyBand)).toBe(false);
  });

  it('reads a square as the note’s own move there, where it names no other', () => {
    const bishop = positionAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6');
    const [BA4, BXC6] = ['b5a4', 'b5c6'];
    const places = { positions: [bishop], own: { pos: bishop, uci: BA4 } };
    const answer = { counts: { [BA4]: 400, [BXC6]: 600 }, total: 1000 };
    const at = new Map([[positionKey(bishop), RATING_BANDS.map(() => answer)]]);
    expect(misstatesPlay('Retreating to a4 is the most common choice.', places, at)).toBe(true);
  });

  it('asks for most rating bands to disagree', () => {
    const wrongIn = (bands: number) =>
      counts(RATING_BANDS.map((_, band) => (band < bands ? usual : swapped)));
    expect(misstatesPlay('The most common move.', onD4, wrongIn(2))).toBe(false);
    expect(misstatesPlay('The most common move.', onD4, wrongIn(3))).toBe(true);
  });

  it('leaves a claim alone where too few games are counted, or its move can’t be played', () => {
    expect(misstatesPlay('The most common move.', onD4, counts(RATING_BANDS.map(() => thin)))).toBe(
      false,
    );
    expect(misstatesPlay('The most common move.', onD4, new Map())).toBe(false);
    expect(misstatesPlay('White usually plays Qh5.', onD4, everyBand)).toBe(false);
  });
});
