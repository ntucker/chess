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
    // The move the note is on.
    ['The most common reply: your knight hits e4.', [{ rank: 1 }]],
    ['This is the second most popular reply.', [{ rank: 2 }]],
    ['This is the second-most common move.', [{ rank: 2 }]],
    ['The usual retreat: the bishop steps out of the way.', [{ rank: 1 }]],
    ['Your usual answer: the bishop steps out of the way.', [{ rank: 1 }]],
    ["Black's typical choice: the knight hits e4.", [{ rank: 1, by: 'black' }]],
    ['Your queen defends the b7 pawn, which is the common reply.', [{ rank: 1 }]],
    ['White plays this most often.', [{ rank: 1 }]],
    ['Humans almost always play this knight move.', [{ rank: 1 }]],
    ['White takes, which is the most commonly played move anyway.', [{ rank: 1 }]],
    ["Black's most common reply hits e4.", [{ rank: 1, by: 'black' }]],
    ['Black defends the g4 pawn with this knight, the second most common reply.', [{ rank: 2 }]],
    // A move the note names, before the rank or after it.
    ['3.Nf3 is the third most common move.', [{ rank: 3, san: 'Nf3' }]],
    ['Bg5 is the usual move, not Be3.', [{ rank: 1, san: 'Bg5' }]],
    [
      'You will see Be3 far more often, but Bg5 is the second most common move.',
      [{ rank: 2, san: 'Bg5' }],
    ],
    ["Qb6 is the move you'll almost always see here.", [{ rank: 1, san: 'Qb6' }]],
    ['Nf3 is the move most often played.', [{ rank: 1, san: 'Nf3' }]],
    ['The most often played reply against e4 is c5.', [{ rank: 1, san: 'c5' }]],
    [
      'Black most often plays g5; against d6 you can take the center.',
      [{ rank: 1, san: 'g5', by: 'black' }],
    ],
    ['Black must defend the e5 pawn, most commonly with f6.', [{ rank: 1, san: 'f6' }]],
    ['The second most common reply, Qh4, is where the fun begins.', [{ rank: 2, san: 'Qh4' }]],
    ["White's usual reply is Be2.", [{ rank: 1, san: 'Be2', by: 'white' }]],
    ["White's best and most common move is Be2.", [{ rank: 1, san: 'Be2', by: 'white' }]],
    // The comma opens another clause, so d5 is no name for the most common move.
    ['c5 is most common, d5 is calmer.', [{ rank: 1, san: 'c5' }]],
    // A side that usually plays one.
    [
      'You threaten d5, so Black usually blocks with d6 first.',
      [{ rank: 1, san: 'd6', by: 'black' }],
    ],
    ['White normally answers with b3.', [{ rank: 1, san: 'b3', by: 'white' }]],
    ['White will usually trade knights with Ne5.', [{ rank: 1, san: 'Ne5', by: 'white' }]],
    ['Black almost always plays d6.', [{ rank: 1, san: 'd6', by: 'black' }]],
    // A piece named in words, or none.
    ['Bringing the knight to c6 is the most common move.', [{ rank: 1, san: 'Nc6' }]],
    ['Bringing the rook to a1 is the most common move.', [{ rank: 1, san: 'Ra1' }]],
    ['Pushing the pawn to d4 is the most common move.', [{ rank: 1, san: 'd4' }]],
    ['Retreating to a4 is the most common choice.', [{ rank: 1, to: 'a4' }]],
    // A rank right before its move.
    ['Against the common g5, answer with h4.', [{ rank: 1, san: 'g5' }]],
    ['We start with the more common Nf6.', [{ rank: 1, san: 'Nf6' }]],
    ['The second most common g5 is calmer.', [{ rank: 2, san: 'g5' }]],
    ["Black's usual d5 follows.", [{ rank: 1, san: 'd5', by: 'black' }]],
    ['This is the Lasker Defense, the more popular choice.', [{ rank: 1 }]],
    // A capture in words.
    [
      'Black usually takes your knight first.',
      [{ rank: 1, takes: { piece: 'knight' }, by: 'black' }],
    ],
    ['White usually takes on e6 here.', [{ rank: 1, takes: { on: 'e6' }, by: 'white' }]],
    [
      'Black usually takes the d4 pawn.',
      [{ rank: 1, takes: { piece: 'pawn', on: 'd4' }, by: 'black' }],
    ],
    [
      'Black will most commonly take your rook with the bishop.',
      [{ rank: 1, takes: { piece: 'rook', with: 'bishop' }, by: 'black' }],
    ],
    // One move against another.
    ['Nd4 is slightly more popular than Bb6.', [{ san: 'Nd4', than: { san: 'Bb6' } }]],
    ['A less popular choice than ...a6.', [{ san: 'a6', than: {} }]],
    ['This is played more often than Qe2.', [{ than: { san: 'Qe2' } }]],
    ['Nf6, which is less common than Nc6.', [{ san: 'Nc6', than: { san: 'Nf6' } }]],
    ['Black plays Nf6, a more common choice than Nc6.', [{ san: 'Nf6', than: { san: 'Nc6' } }]],
    ['The more popular choice than Bb6.', [{ than: { san: 'Bb6' } }]],
    ['After Nf3 this is more popular than e4.', [{ than: { san: 'e4' } }]],
    // Moves and squares the claim is not about.
    ['After Nf6, Bg5 is common; the most common move after Nf6 hits e4.', [{ rank: 1 }]],
    ['After your Nf6, this is the most common reply.', [{ rank: 1 }]],
    ['Against e4 this is your most common answer.', [{ rank: 1 }]],
    ['This hits e5 and is the most common move.', [{ rank: 1 }]],
    ['The c6 knight falls to the most common move.', [{ rank: 1 }]],
    ['This attacks e5 and is the most common move.', [{ rank: 1 }]],
    ['The d4 pawn falls to the most common move.', [{ rank: 1 }]],
  ])('reads "%s"', (text, claims) => {
    expect(playClaims(text)).toEqual(claims);
  });

  it.each([
    'The most common move at master level is Nf3.',
    'At high level, the most common move is Nf3.',
    'Among top players Nf3 is the most common move.',
    'This is the most common mistake here.',
    'The French is one of the oldest and most played defences.',
    'The most popular plan is to castle short.',
    'The most common idea is to castle short.',
    'The most common setup is solid.',
    'You usually play h3 first.',
    'Most often you retreat the knight.',
    'White usually lets you take the pawn.',
    'Black usually takes over the center.',
    'Your usual e6 fails here.',
    'Your more common Nf6 fails here.',
    'This is not the usual Nf3.',
    'Nf3 hits the common e5 pawn.',
    "Black usually takes your knight's defender.",
    'The common Nf3 and d4 setup is solid.',
    'Nf3, g3 and Bg2 are more popular than d4.',
    'Nf3 is not more common than e4.',
    'This is not more common than e4.',
    'Nf3 develops, and the bishop move is less popular than Be2.',
    'Castling is more common than taking the bishop.',
    'Black usually goes for Nf6, g6 and Bg7.',
    'Black usually goes for g6 and Bg7.',
    'Black usually plays c5 together with Bd6.',
    'White usually plays Nc3 or Nf3.',
    'Nf3 offers a pawn; delaying Bc4 is less sharp than the usual move.',
    'Nbd2 is not the typical answer.',
    "This isn't the most common move.",
    'This is not most common.',
    'h3 is almost always a good move.',
    'This is a common reply.',
    'You can take, but blocking with the bishop is the most popular.',
    'The usual setup is solid.',
    'Bg5 is fine, but Black most often trades queens.',
    'You are ready for the usual reply.',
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
    expect(misstates('The second most common move.', onD4, everyBand(games(300, 600)))).toBe(true);
    // A pair is tied for both moves or for neither.
    const near = everyBand(games(3507, 3166));
    expect(misstates('d4 is the most common move.', onD4, near)).toBe(true);
    expect(misstates('e4 is the second most common move.', onD4, near)).toBe(true);
    const exactly = everyBand(games(286, 260));
    expect(misstates('d4 is the most common move.', onD4, exactly)).toBe(false);
    expect(misstates('e4 is the second most common move.', onD4, exactly)).toBe(false);
    expect(misstates('The most common move.', onD4, everyBand(games(500, 400)))).toBe(true);
  });

  it('reads a square a piece goes to as the note’s own move there, not as the pawn move', () => {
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
    expect(
      placedClaims('Ne2 is the most common move.', { pos: knights, uci: 'g1e2' }),
    ).toMatchObject([[{ pos: knights, uci: 'g1e2' }]]);
  });

  it('reads a named move as the note’s own where it is that move, not as a reply too', () => {
    // Black's knight could take back there, which the note would name the same.
    const pos = positionAfter('e4', 'e5', 'Nc3', 'Nf6', 'Bc4', 'd5');
    expect(placedClaims('Nxd5 is the most played option.', { pos, uci: 'c3d5' })).toMatchObject([
      [{ pos, uci: 'c3d5' }],
    ]);
  });

  it('reads a move only for the side the note says plays it', () => {
    // d5 could be Black's reply, and White can't play it here.
    expect(placedClaims("Black's most common reply is d5.", onD4)).toMatchObject([
      [{ uci: 'd7d5' }],
    ]);
    expect(placedClaims("White's most common reply is d5.", onD4)).toEqual([[]]);
    expect(placedClaims("Black's most common reply.", onD4)).toEqual([[]]);
  });

  it('reads a capture in words as any that fits it, and holds it if one ranks', () => {
    const pos = positionAfter('e4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nf6');
    const [NXF6, NG3] = ['e4f6', 'e4g3'];
    const place = { pos };
    const counted = (counts: ExplorerAnswer['counts']) =>
      at(
        pos,
        RATING_BANDS.map(() => ({ counts, total: 1000 })),
      );
    const text = 'White usually takes the knight.';
    expect(placedClaims(text, place)).toMatchObject([[{ uci: NXF6 }]]);
    expect(misstates(text, place, counted({ [NXF6]: 700, [NG3]: 300 }))).toBe(false);
    expect(misstates(text, place, counted({ [NXF6]: 300, [NG3]: 700 }))).toBe(true);
    expect(placedClaims('White usually takes on f6 with the knight.', place)).toMatchObject([
      [{ uci: NXF6 }],
    ]);
    for (const other of ['the queen', 'on d5', 'the knight with the queen']) {
      expect(placedClaims(`White usually takes ${other}.`, place)).toEqual([[]]);
    }
  });

  it('holds a comparison unless the other move is played clearly more', () => {
    expect(misstates('A less popular choice than e4.', onD4, usual)).toBe(false);
    expect(misstates('A more popular choice than e4.', onD4, usual)).toBe(true);
    expect(misstates('Nf3 is more common than e4.', onD4, usual)).toBe(true);
    expect(misstates('Nf3 is less common than e4.', onD4, usual)).toBe(false);
    expect(misstates('More common than e4.', onD4, everyBand(games(500, 470)))).toBe(false);
    expect(misstates('More common than Qh5.', onD4, usual)).toBeUndefined();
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
