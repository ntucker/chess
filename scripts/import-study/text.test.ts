import { describe, expect, it } from '@jest/globals';

import { parsePosition, sanToUci } from '@/game/replay';

import {
  claimsResults,
  condemnedMoves,
  letterCastling,
  moveInWords,
  namedMoves,
  readComment,
  shorten,
  sideDoes,
  textVerdicts,
  withoutCitation,
  mentionsWinRate,
  withoutWinRates,
} from './text';

describe('letterCastling', () => {
  it('writes castling in zeros with letters, leaving scores alone', () => {
    expect(letterCastling('9.0-0-0 Bb7 10.a3 0-0, not the score 10-0 or 1-0')).toBe(
      '9.O-O-O Bb7 10.a3 O-O, not the score 10-0 or 1-0',
    );
  });
});

describe('withoutCitation', () => {
  it('drops a comment that only cites the chapter it was copied from', () => {
    expect(
      withoutCitation(
        'Tarrasch Variation: - Theory B, French Defence: Complete Repertoire: White - Black, https://lichess.org/study/KHRUxEM1/Bj2dzMTU,',
      ),
    ).toBe('');
    expect(
      withoutCitation(
        'Chapter 3: - Advance Variation, French Defence - Complete Repertoire:\nChapter #4,\nhttps://lichess.org/study/GZi874Eu/8YPVonGG, 2022.07.11',
      ),
    ).toBe('');
  });

  it('drops a chapter title that ends in a move glyph or a bare glyph', () => {
    expect(
      withoutCitation(
        "French Defence - Variation line 31, Interactive - Napoleon's French\nDefence - Complete Repertoire: French - Classical Rubinstein Variation e4\ne6 d4 d5 Nc3 dxe4! Variation Line #2, https://lichess.org/study/wXXtCxpM/rLVrvAaZ, 2022.08.01",
      ),
    ).toBe('');
    expect(
      withoutCitation(
        '? - Advance Variation - Theory B, French Defence: Complete Repertoire:\nChapter 4, https://lichess.org/study/KHRUxEM1/dXhakiRA,',
      ),
    ).toBe('');
  });

  it('keeps the sentences before a citation at the end', () => {
    expect(
      withoutCitation(
        'Black must play ...c5 to hit d4. See https://lichess.org/study/abcd1234/efgh5678',
      ),
    ).toBe('Black must play ...c5 to hit d4.');
  });

  it('keeps a comment about the game', () => {
    const text = 'Bxh4 is just not possible because of h5! The bishop is now trapped!';
    expect(withoutCitation(text)).toBe(text);
  });
});

describe('withoutWinRates', () => {
  it('drops the sentences that quote a win rate', () => {
    expect(
      withoutWinRates(
        '86% winrate for Black.\nNo need to sacrifice the c6 knight for a pawn, you can play Ne7.',
      ),
    ).toBe('No need to sacrifice the c6 knight for a pawn, you can play Ne7.');
    expect(
      withoutWinRates('The most successful move! The winrates jump from 47 to 55%. We develop.'),
    ).toBe('The most successful move! We develop.');
    expect(withoutWinRates('49%.\nIf White plays Bc2, we play Qb6.')).toBe(
      'If White plays Bc2, we play Qb6.',
    );
    expect(withoutWinRates('Black scores 54% here.')).toBe('');
    expect(withoutWinRates("White's winrate is 62%, but we're used to it. ;)\nPlay Nf6.")).toBe(
      'Play Nf6.',
    );
    expect(withoutWinRates('61% win-rate for Black. 61 win rate here.')).toBe('');
    expect(withoutWinRates('Black scores 54% here. ... Qe2 wins.')).toBe('... Qe2 wins.');
    expect(withoutWinRates('Black is worse. !! Play Nf6. 61% winrate for Black.')).toBe(
      'Black is worse. !! Play Nf6.',
    );
    expect(withoutWinRates('61 winrate for Black here.\nIf a3, play Bd7.')).toBe(
      'If a3, play Bd7.',
    );
  });

  it('keeps the point of a sentence that adds a win rate to it', () => {
    expect(
      withoutWinRates('Black retreats. Now you *could* play 7. d6 here, which has a 65% winrate.'),
    ).toBe('Black retreats. Now you *could* play 7. d6 here.');
    expect(withoutWinRates('Although h6 has a 100% winrate, I recommend playing Be6.')).toBe(
      'I recommend playing Be6.',
    );
    expect(withoutWinRates("It's an equal game, but White has the 61% winrate here!")).toBe(
      "It's an equal game!",
    );
    expect(withoutWinRates('White has a +3.6 advantage and a 69% winrate.')).toBe(
      'White has a +3.6 advantage.',
    );
    expect(withoutWinRates('Instead we play this fine move that scores a 54% winrate!')).toBe(
      'Instead we play this fine move!',
    );
    expect(withoutWinRates('Up material, but still 0.0, although white has a 54% winrate :D')).toBe(
      'Up material, but still 0.0.',
    );
  });

  it('ends a kept point once, after a move glyph too', () => {
    expect(withoutWinRates('Play Nc3!, which has a 60% winrate.')).toBe('Play Nc3!');
  });

  it('drops the whole sentence when the win rate is its point', () => {
    expect(withoutWinRates('Also, white is the one with a whopping 55% winrate!')).toBe('');
    expect(withoutWinRates('At first glance, the winrates look bad with Black scoring 50%.')).toBe(
      '',
    );
    expect(withoutWinRates('Overall 65% Winrate for Black, 64% if White takes on c6.')).toBe('');
    expect(withoutWinRates('Play d4. (40%w,40%=,20%b).')).toBe('Play d4.');
  });

  it('drops dots left after a dropped sentence unless a move follows them', () => {
    expect(withoutWinRates('Play Nf6. 61% winrate for Black. ...')).toBe('Play Nf6.');
    expect(withoutWinRates('Play Nf6. 61% winrate for Black. ;) !!')).toBe('Play Nf6.');
  });

  it('reads "percent" only before a win-rate word', () => {
    expect(withoutWinRates('A 60 percent win-rate for Black. Play Nf6.')).toBe('Play Nf6.');
    const advice = 'Black scores better with a 2 percent space edge.';
    expect(withoutWinRates(advice)).toBe(advice);
  });

  it('keeps other numbers and blank lines', () => {
    const text =
      'Played in over 40% of all games, 3. Nc3 is the main line.\n\nBlack will 80% of the time mess up.';
    expect(withoutWinRates(text)).toBe(text);
  });
});

describe('mentionsWinRate', () => {
  it('finds a win rate given without its number', () => {
    expect(mentionsWinRate('11. Nxg5 has a high winrate for White but is dubious.')).toBe(true);
    expect(mentionsWinRate('It is not best, but it scores best for Black in practice.')).toBe(true);
    expect(mentionsWinRate('The most successful move!')).toBe(true);
    expect(mentionsWinRate('Black wins a pawn.')).toBe(false);
    expect(mentionsWinRate('White was successful in rerouting the knight.')).toBe(false);
  });
});

describe('claimsResults', () => {
  it('finds how often a side wins, in words', () => {
    expect(claimsResults("Most of the games I've won in this line came from Ba6.")).toBe(true);
    expect(claimsResults('This usually is enough for black to win practically.')).toBe(true);
    expect(claimsResults("White usually doesn't win with any other move.")).toBe(true);
    expect(claimsResults('White wins the majority of games in the OB.')).toBe(true);
    expect(claimsResults('White usually won from here.')).toBe(true);
    expect(claimsResults('White usually can win at least an additional pawn.')).toBe(false);
  });
});

describe('namedMoves', () => {
  it('reads numbered and bare moves, continuing the count', () => {
    expect(namedMoves('Trap: 9...Qa5+? 10.Nc3 e6 and Black is losing.')).toEqual([
      { san: 'Qa5', ply: 18, side: 'black', glyph: '?' },
      { san: 'Nc3', ply: 19, side: 'white' },
      { san: 'e6', ply: 20, side: 'black' },
    ]);
  });

  it('reads ... as a black move with no number', () => {
    expect(namedMoves('play ...Nd7 and ...O-O')).toEqual([
      { san: 'Nd7', side: 'black' },
      { san: 'O-O', side: 'black' },
    ]);
  });

  it('reads ... written right after a move', () => {
    expect(namedMoves('Qxd4...Qxd4 Nc3')).toEqual([
      { san: 'Qxd4' },
      { san: 'Qxd4', side: 'black' },
      { san: 'Nc3', side: 'white' },
    ]);
  });
});

describe('condemnedMoves', () => {
  it('reads ?, ?? and ?!, but not ! or !?', () => {
    expect(
      condemnedMoves('5.e3? Nc6 6.Nf3?? Bg4 7.h3?! Bh5 8.g4! Bg6 9.Nh4!?').map(({ san }) => san),
    ).toEqual(['e3', 'Nf3', 'h3']);
  });

  it('reads the last move its sentence names before "dubious", keeping its number', () => {
    const comment =
      'Worth mentioning that 11. Nxg5 has a high winrate for White but is a dubious move because after Bxg5 Bxg5 Qxg5 Nxd5, Black has Kf8.';
    expect(condemnedMoves(comment)).toEqual([{ san: 'Nxg5', ply: 21, side: 'white' }]);
  });

  it('reads the move right after "dubious" before any the sentence named', () => {
    for (const written of ['5.Nxe5', '5. Nxe5', '5 . Nxe5'])
      expect(condemnedMoves(`After 4...Nf6 the dubious ${written} wins a pawn.`)).toEqual([
        { san: 'Nxe5', ply: 9, side: 'white' },
      ]);
    for (const called of [
      'a dubious',
      'this dubious',
      'the objectively dubious',
      'a rather dubious',
      'an extremely dubious',
    ])
      expect(condemnedMoves(`After 4...Nf6 ${called} 5.Nxe5 wins a pawn.`)).toEqual([
        { san: 'Nxe5', ply: 9, side: 'white' },
      ]);
  });

  it('reads the move before "is dubious", not one after it or in a longer word', () => {
    for (const comment of [
      '11. Nxg5 is dubious 12. Bd3 Qxd3.',
      '11. Nxg5 is dubious 12.Bd3 Qxd3.',
      '11. Nxg5 is dubious\n12.Bd3 Qxd3.',
      'After 11. Nxg5 the knight is dubious 12.Bd3 Qxd3.',
    ])
      expect(condemnedMoves(comment).map(({ san }) => san)).toEqual(['Nxg5']);
    expect(condemnedMoves('11. Nxg5 is dubiously placed.')).toEqual([]);
  });

  it('reads no move for "dubious" before its sentence names one', () => {
    expect(condemnedMoves('Play 5.Nf3. It looks dubious, but after 6.Bd3 White is fine.')).toEqual(
      [],
    );
  });
});

describe('shorten', () => {
  it('keeps a short first sentence', () => {
    expect(shorten('White grabs space. Then plays c3.')).toBe('White grabs space.');
  });

  it('reads past move numbers and glyphs on moves', () => {
    expect(shorten('Trap: 5.e6? fxe6 and White is worse. Then more.')).toBe(
      'Trap: 5.e6? fxe6 and White is worse.',
    );
    expect(shorten('After 4. Nf3 Black plays ...e6! with ease. Next.')).toBe(
      'After 4. Nf3 Black plays ...e6! with ease.',
    );
    expect(shorten('Trap: 15...bxc6? Nxc6 wins. More.')).toBe('Trap: 15...bxc6? Nxc6 wins.');
  });

  it('ends a sentence at a number or a move that ends it', () => {
    expect(shorten('The knight is lost on move 12. Black resigns.')).toBe(
      'The knight is lost on move 12.',
    );
    expect(shorten('Black should play Nf6! Then White is stuck.')).toBe('Black should play Nf6!');
    expect(shorten('...Nc6! Black plans ...Nb4. More.')).toBe('...Nc6! Black plans ...Nb4.');
    expect(shorten('12. Nf3! Black is lost. More.')).toBe('12. Nf3! Black is lost.');
    expect(shorten('Nf3! Nf6! Black is lost. More.')).toBe('Nf3! Nf6! Black is lost.');
  });

  it('cuts a long sentence at the word limit', () => {
    const long = Array.from({ length: 30 }, (_, i) => `w${i}`).join(' ');
    expect(shorten(long).split(' ')).toHaveLength(20);
    expect(shorten(long).endsWith('w19…')).toBe(true);
  });
});

describe('textVerdicts', () => {
  it.each([
    ['White keeps a small edge.', ['white']],
    ['You are slightly worse here.', ['white']],
    ['Black is a bit better.', ['black']],
    ['The position is level.', ['equal']],
    ['White is not better after this.', []],
  ])('%s', (text, directions) => {
    expect([...textVerdicts(text, 'black')]).toEqual(directions);
  });
});

describe('sideDoes', () => {
  it('names the other side, and speaks to the learner as "you"', () => {
    expect(sideDoes('white', 'black', 'is losing')).toBe('White is losing');
    expect(sideDoes('black', 'black', 'is in big trouble')).toBe('you are in big trouble');
    expect(sideDoes('black', 'black', 'gets mated')).toBe('you get mated');
    expect(sideDoes('black', 'black', 'drops a piece')).toBe('you drop a piece');
  });
});

describe('moveInWords', () => {
  const words = (fen: string, san: string) => {
    const pos = parsePosition(fen)!;
    return moveInWords(pos, sanToUci(pos, san)!);
  };

  it('says a move without notation, naming its square', () => {
    expect(words('4k3/8/8/8/3p4/5N2/8/4K3 w - - 0 1', 'Nxd4')).toBe('Taking on d4 with the knight');
    expect(words('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'exd5')).toBe('Taking on d5 with the pawn');
    expect(words('3qk3/8/8/8/8/8/8/4K3 b - - 0 1', 'Qa5+')).toBe('Checking with the queen on a5');
    expect(words('1n2k3/8/5n2/8/8/8/8/4K3 b - - 0 1', 'Nbd7')).toBe('Moving the knight to d7');
    expect(words('4k3/7p/8/8/8/8/8/4K3 b - - 0 1', 'h6')).toBe('Pushing the pawn to h6');
    expect(words('r3k3/8/8/8/8/8/8/4K3 b q - 0 1', 'O-O-O')).toBe('Castling long');
  });

  it('says check, mate and promotion', () => {
    expect(words('4k3/5p2/8/8/2B5/8/8/4K3 w - - 0 1', 'Bxf7+')).toBe(
      'Taking on f7 with the bishop, giving check',
    );
    expect(words('4r1k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 1', 'Rxe1#')).toBe(
      'Taking on e1 with the rook, giving mate',
    );
    expect(words('rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', 'Qh4#')).toBe(
      'Mating with the queen on h4',
    );
    expect(words('5k2/8/8/8/8/8/8/4K2R w K - 0 1', 'O-O+')).toBe('Castling short, giving check');
    expect(words('8/4P3/8/8/8/8/k7/4K3 w - - 0 1', 'e8=Q')).toBe(
      'Pushing the pawn to e8 and promoting to a queen',
    );
    expect(words('3r4/4Pk2/8/8/8/8/8/4K3 w - - 0 1', 'exd8=N+')).toBe(
      'Taking on d8 with the pawn and promoting to a knight, giving check',
    );
  });
});

describe('readComment', () => {
  it('letters castling, then drops the citation and win rates', () => {
    expect(
      readComment(
        ' Castle with 0-0. 61% winrate for Black. See https://lichess.org/study/abcd1234/efgh5678 ',
      ),
    ).toBe('Castle with O-O.');
  });
});
