import { describe, expect, it } from '@jest/globals';

import { makeUci } from 'chessops/util';

import { parsePositionKey } from '@/game/replay';

import type { Lesson, PositionKey } from './lesson';
import { impliedEnds } from './impliedEnds';
import {
  ADVANCE,
  guideMoves,
  keyAfter,
  MAIN,
  readShippedLesson,
  SAMPLE,
  uciLine,
  WITH_RARE,
  withMoves,
} from './lesson.fixture';
import {
  bookLabel,
  bookMoves,
  bookMovesAt,
  candidates,
  captionName,
  engineCandidates,
  explorerBand,
  FEWEST_RARE,
  RARE_SHARE,
  ALWAYS_LISTED,
  guideMove,
  entryWithMoves,
  lineKeys,
  lineVariation,
  lineVariationId,
  nameWithin,
  opponentBand,
  shareSource,
  pathNames,
  rowShare,
  rowVariation,
  asksShares,
  variationPath,
} from './select';

const ucis = (lesson: Lesson, key: string, band: number | undefined) =>
  candidates(lesson, key, band).map(({ move }) => move.uci);

describe('entryWithMoves', () => {
  it("is the guide's entry where the guide has moves", () => {
    expect(entryWithMoves(SAMPLE, keyAfter(...MAIN))).toBe(SAMPLE.positions[keyAfter(...MAIN)]);
  });

  it("is undefined at a guide line's end, which the file keeps no entry for", () => {
    const end = keyAfter(...MAIN, 'e5', 'c5', 'dxc5', 'Nc6', 'Nf3', 'Bg4', 'Bb5', 'Qa5+');
    expect(end in SAMPLE.positions).toBe(false);
    expect(entryWithMoves(SAMPLE, end)).toBeUndefined();
  });

  it('is undefined where the entry has no moves', () => {
    const key = keyAfter('e4', 'e5');
    const noted: Lesson = {
      ...SAMPLE,
      positions: { ...SAMPLE.positions, [key]: { variation: 'caro-kann', moves: [] } },
    };
    expect(entryWithMoves(noted, key)).toBeUndefined();
  });
});

describe('candidates', () => {
  const key = keyAfter(...MAIN);

  it('lists the most played in the band first', () => {
    // 1400 band: e5 960, exd5 820, Nc3 690, Nd2 280; 1000 band: exd5 620 leads.
    expect(ucis(SAMPLE, key, 2)).toEqual(['e4e5', 'e4d5', 'b1c3', 'b1d2']);
    expect(ucis(SAMPLE, key, 0)).toEqual(['e4d5', 'e4e5', 'b1c3', 'b1d2']);
  });

  it("gives each move its share of the band's games, and what its row shows", () => {
    const [advance] = candidates(SAMPLE, key, 2);
    expect(advance).toMatchObject({
      san: 'e5',
      from: 'e4',
      to: 'e5',
      next: keyAfter(...MAIN, 'e5'),
      variation: 'advance',
    });
    expect(advance.share).toBeCloseTo(960 / (960 + 820 + 690 + 280));
  });

  it("keeps the file's order for ties and for moves without counts", () => {
    const tied = withMoves(SAMPLE, key, (moves) =>
      moves.map((move) => ({ ...move, games: [1, 1, 1, 1, 1] })),
    );
    expect(ucis(tied, key, 2)).toEqual(['e4e5', 'e4d5', 'b1c3', 'b1d2']);

    const partly = withMoves(SAMPLE, key, ([e5, ...rest]) => [
      { ...e5, games: undefined },
      ...rest,
    ]);
    expect(ucis(partly, key, 2)).toEqual(['e4d5', 'b1c3', 'b1d2', 'e4e5']);
    expect(candidates(partly, key, 2).at(-1)!.share).toBeUndefined();

    const none = withMoves(SAMPLE, key, (moves) =>
      moves.map((move) => ({ ...move, games: undefined })),
    );
    expect(ucis(none, key, 2)).toEqual(['e4e5', 'e4d5', 'b1c3', 'b1d2']);
    expect(candidates(none, key, 2).map(({ share }) => share)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("keeps the file's order without a band", () => {
    expect(ucis(SAMPLE, key, undefined)).toEqual(['e4e5', 'e4d5', 'b1c3', 'b1d2']);
  });

  it('names castling by its king move', () => {
    const [castles] = candidates(
      SAMPLE,
      keyAfter(...MAIN, 'e5', 'Bf5', 'Nf3', 'e6', 'Be2', 'c5'),
      2,
    );
    expect(castles).toMatchObject({ san: 'O-O', from: 'e1', to: 'g1', move: { uci: 'e1g1' } });
  });

  it('is empty at a guide end and beyond the guide', () => {
    expect(
      candidates(
        SAMPLE,
        keyAfter(...MAIN, 'e5', 'c5', 'dxc5', 'Nc6', 'Nf3', 'Bg4', 'Bb5', 'Qa5+'),
        2,
      ),
    ).toEqual([]);
    expect(candidates(SAMPLE, keyAfter('e4', 'e5'), 2)).toEqual([]);
  });

  it('keeps the variation it is played in for a move that ends its line', () => {
    const ending = withMoves(SAMPLE, key, (moves) => [...moves, { uci: 'f1c4' }]);
    expect(candidates(ending, key, 2).at(-1)).toMatchObject({
      san: 'Bc4',
      variation: SAMPLE.positions[key].variation,
    });
  });
  describe('rare moves', () => {
    const rareOnes = (lesson: Lesson, at: PositionKey, band: number | undefined) =>
      candidates(lesson, at, band)
        .filter(({ rare }) => rare)
        .map(({ move }) => move.uci);

    it("marks an opponent's move rare past the most played five", () => {
      expect(ucis(WITH_RARE, key, 2)).toEqual([
        'e4e5',
        'e4d5',
        'b1c3',
        'b1d2',
        'f2f3',
        'h2h3',
        'a2a3',
        'g2g3',
        'b2b3',
      ]);
      expect(rareOnes(WITH_RARE, key, 2)).toEqual(['h2h3', 'a2a3', 'g2g3', 'b2b3']);
    });

    it('marks rare moves only when at least FEWEST_RARE are rare', () => {
      // The sample's four and f3 are listed; the rare moves follow.
      const rareMoves = (n: number) =>
        withMoves(WITH_RARE, key, (moves) => moves.slice(0, ALWAYS_LISTED + n));
      expect(rareOnes(rareMoves(FEWEST_RARE - 1), key, 2)).toEqual([]);
      expect(rareOnes(rareMoves(FEWEST_RARE), key, 2)).toEqual(['h2h3', 'a2a3', 'g2g3']);
    });

    it('never marks a move in a short list', () => {
      const short = withMoves(SAMPLE, key, (moves) => [
        ...moves,
        { uci: 'f2f3', games: [1, 1, 1, 1, 1] },
      ]);
      expect(candidates(short, key, 2)).toHaveLength(ALWAYS_LISTED);
      expect(rareOnes(short, key, 2)).toEqual([]);
    });

    it('never marks a marked mistake, a trap to show, and lists it before the rare ones', () => {
      const shown = withMoves(WITH_RARE, key, (moves) =>
        moves.map((move) => (move.uci === 'a2a3' ? { ...move, mistake: {} } : move)),
      );
      expect(rareOnes(shown, key, 2)).toEqual(['h2h3', 'g2g3', 'b2b3']);
      expect(ucis(shown, key, 2)[ALWAYS_LISTED]).toBe('a2a3');
    });

    it('never marks a move without counts', () => {
      expect(rareOnes(WITH_RARE, key, undefined)).toEqual([]);
    });

    it('never marks the most played five, even when every move is rarely played', () => {
      const pos = parsePositionKey(key)!;
      const every = [...pos.allDests()].flatMap(([from, dests]) =>
        [...dests].map((to) => ({ uci: makeUci({ from, to }), games: [1, 1, 1, 1, 1] })),
      );
      expect(every.length).toBeGreaterThan(1 / RARE_SHARE);
      const allRare = withMoves(SAMPLE, key, () => every);
      expect(rareOnes(allRare, key, 2)).toEqual(every.slice(ALWAYS_LISTED).map(({ uci }) => uci));
    });

    it("never marks the learner's moves, however rarely played", () => {
      const learnerKey = keyAfter('e4');
      const rarely = withMoves(SAMPLE, learnerKey, ([c6]) => [
        { ...c6, games: [1000, 1000, 1000, 1000, 1000] },
        { uci: 'd7d6', games: [1, 1, 1, 1, 1] },
      ]);
      expect(rareOnes(rarely, learnerKey, 2)).toEqual([]);
    });
  });
});

describe('engineCandidates', () => {
  /** Stockfish's lines at `key`, best first, each scored `pawns` for White. */
  const labels = (key: PositionKey, lines: [string, number][]) =>
    engineCandidates(
      SAMPLE,
      key,
      lines.map(([uci, pawns]) => ({ uci, evaluation: { score: 0.5, pawns } })),
    ).map(({ san, engine }) => `${san} ${engine?.label}`);

  it("labels each move by how it changes the position for the learner, on either side's turn", () => {
    // The learner (Black) to move: the best keeps the position, the rest lose some of it.
    expect(
      labels(keyAfter('e4', 'c6', 'Qh5'), [
        ['g8f6', -1.5],
        ['d7d5', -1.1],
      ]),
    ).toEqual(['Nf6 0.0', 'd5 \u22120.4']);
    // The opponent to move: its best keeps the position too, and its worse moves help the learner.
    expect(
      labels(keyAfter('e4', 'c6', 'Qh5', 'Nf6'), [
        ['h5e2', -1.5],
        ['h5f3', -2],
      ]),
    ).toEqual(['Qe2 0.0', 'Qf3 +0.5']);
  });
});

describe('rowShare', () => {
  const [nf6, d5] = engineCandidates(SAMPLE, keyAfter('e4', 'c6', 'Qh5'), [
    { uci: 'g8f6', evaluation: { score: 0.5, pawns: 0 } },
    { uci: 'd7d5', evaluation: { score: 0.5, pawns: 0 } },
  ]);
  const counted = { ...nf6, share: 0.6 };
  const lichess = { shares: { g8f6: 0.3 }, source: { from: 'lichess', band: 1400 } } as const;
  const maia = { shares: { g8f6: 0.2 }, source: { from: 'maia', rating: 1500 } } as const;

  it('gives a row without a share its live one, and 0 to a move nobody played', () => {
    expect(rowShare(nf6, lichess)).toEqual({ share: 0.3, from: lichess.source });
    expect(rowShare(d5, lichess)).toEqual({ share: 0, from: lichess.source });
  });

  it("keeps the guide's count beside lichess's, and its own share until shares arrive", () => {
    expect(rowShare(counted, lichess)).toEqual({ share: 0.6 });
    expect(rowShare(d5, undefined)).toEqual({ share: undefined });
  });

  it("gives every row Maia's estimate where too few games reach the position", () => {
    expect(rowShare(counted, maia)).toEqual({ share: 0.2, from: maia.source });
  });
});

describe('asksShares', () => {
  const [nf6, d5] = engineCandidates(SAMPLE, keyAfter('e4', 'c6', 'Qh5'), [
    { uci: 'g8f6', evaluation: { score: 0.5, pawns: 0 } },
    { uci: 'd7d5', evaluation: { score: 0.5, pawns: 0 } },
  ]);
  const counted = { ...nf6, share: 0.6 };

  it('asks where more than one row is listed and some has no share', () => {
    expect(asksShares([nf6, d5])).toBe(true);
    expect(asksShares([counted, d5])).toBe(true);
  });

  it('asks nothing for a lone row, or where every row has a share', () => {
    expect(asksShares([nf6])).toBe(false);
    expect(asksShares([counted, { ...d5, share: 0.4 }])).toBe(false);
  });

  it("asks nothing for a trap's reply, which shows the share its guide counts", () => {
    const reply = { kind: 'reply', share: 0.3, mates: false, best: false } as const;
    expect(asksShares([counted, d5], new Map([['d7d5', reply]]))).toBe(false);
    expect(asksShares([counted, d5], new Map([['d7d5', { ...reply, share: undefined }]]))).toBe(
      true,
    );
  });
});

describe('explorerBand', () => {
  it.each([
    [1100, 1000],
    [1500, 1400],
    [1900, 1800],
    ['stockfish', 1800],
  ] as const)("reads %s from lichess's %i band", (opponent, band) => {
    expect(explorerBand(opponent)).toBe(band);
  });
});

describe('rowVariation', () => {
  /** The variation Stockfish's `uci` leads into after `line`, in `lesson`. */
  const engineRow = (lesson: Lesson, line: string[], uci: string) => {
    const keys = lineKeys(line);
    const [row] = engineCandidates(lesson, keys.at(-1)!, [
      { uci, evaluation: { score: 0.5, pawns: 0 } },
    ]);
    return rowVariation(lesson, lineVariationId(lesson, keys), row);
  };

  it("names the variation of Stockfish's move that leads back into the guide", () => {
    expect(engineRow(SAMPLE, uciLine('e4'), 'c7c6')).toBe(
      SAMPLE.positions[keyAfter('e4', 'c6')].variation,
    );
  });

  it("names none for Stockfish's move that leads beyond the guide", () => {
    expect(engineRow(SAMPLE, uciLine(...MAIN), 'f1c4')).toBeUndefined();
  });

  it("names the variation of Stockfish's move into a line's end the file keeps no entry for", () => {
    // From the end of 1.e4 e5 2.Bc4 Nc6 3.Nf3, Stockfish's 3...Bc5 ends another line.
    const bc4 = readShippedLesson('bc4-system');
    const line = uciLine('e4', 'e5', 'Bc4', 'Nc6', 'Nf3');
    expect(keyAfter('e4', 'e5', 'Bc4', 'Nc6', 'Nf3', 'Bc5') in bc4.positions).toBe(false);
    expect(engineRow(bc4, line, 'f8c5')).toBe('bishop-s-opening-classical-defence');
  });

  it("is a guide row's own variation", () => {
    const [row] = candidates(SAMPLE, keyAfter('e4'), undefined);
    expect(rowVariation(SAMPLE, undefined, row)).toBe(row.variation);
  });
});

describe('opponentBand', () => {
  it.each([
    [1100, 0],
    [1200, 1],
    [1300, 1],
    [1400, 2],
    [1500, 2],
    [1600, 3],
    [1700, 3],
    [1800, 4],
    [1900, 4],
    ['stockfish', 4],
  ] as const)('reads %s from band %i', (opponent, band) => {
    expect(opponentBand(SAMPLE, opponent)).toBe(band);
  });

  it('is undefined for a lesson without counts', () => {
    expect(opponentBand({ ...SAMPLE, popularity: undefined }, 1500)).toBeUndefined();
  });
});

describe('shareSource', () => {
  it('names the band a Maia rating reads, with its speeds', () => {
    expect(shareSource(SAMPLE, 1500)).toMatch(
      /rated 1400–1599 play each move in .+ games\. That's the band for your opponent's 1500\.$/,
    );
  });

  it('names the top band open-ended for Stockfish', () => {
    expect(shareSource(SAMPLE, 'stockfish')).toMatch(
      /rated 1800–1999 .+ at or below Stockfish's estimated 3200\.$/,
    );
  });

  it('is undefined for a lesson without counts', () => {
    expect(shareSource({ ...SAMPLE, popularity: undefined }, 1500)).toBeUndefined();
  });
});

describe('guideMove', () => {
  it('finds a move as the guide stores it, and nothing for other moves', () => {
    expect(guideMove(SAMPLE, keyAfter('e4'), 'c7c6')).toMatchObject({ uci: 'c7c6', book: true });
    expect(guideMove(SAMPLE, keyAfter('e4'), 'e7e5')).toBeUndefined();
    expect(guideMove(SAMPLE, keyAfter('e4', 'e5'), 'g1f3')).toBeUndefined();
  });
});

describe('bookMoves', () => {
  it("labels the learner's guide moves, not the opponent's or moves off the guide", () => {
    expect(bookMoves(SAMPLE, uciLine(...ADVANCE, 'a6'))).toEqual([
      undefined,
      'book',
      undefined,
      'book',
      undefined,
      undefined,
    ]);
  });

  it("labels an opened opportunity's move the book doesn't play as the opportunity's", () => {
    expect(bookLabel({ uci: 'e2e4', guided: true })).toBe('opportunity');
    expect(bookLabel({ uci: 'e2e4' })).toBeUndefined();
  });

  it("labels a book move an opportunity's line added as the opportunity's", () => {
    const key = keyAfter('e4');
    const at = SAMPLE.positions[key];
    const found = {
      ...SAMPLE,
      positions: {
        ...SAMPLE.positions,
        [key]: { ...at, moves: at.moves.map((move) => ({ ...move, found: move.book })) },
      },
    };
    expect(bookMoves(found, uciLine('e4', 'c6'))).toEqual([undefined, 'opportunity']);
  });
});

describe('bookMovesAt', () => {
  it("lists a position's book moves with their labels, an opportunity's as its own", () => {
    const key = keyAfter('e4');
    expect(bookMovesAt(SAMPLE, key)).toEqual(new Map([['c7c6', 'book']]));
    const at = SAMPLE.positions[key];
    const found = {
      ...SAMPLE,
      positions: {
        ...SAMPLE.positions,
        [key]: { ...at, moves: at.moves.map((move) => ({ ...move, found: move.book })) },
      },
    };
    expect(bookMovesAt(found, key)).toEqual(new Map([['c7c6', 'opportunity']]));
  });
});

describe('variationPath', () => {
  it('lists the opening first', () => {
    const names = (id: string) => variationPath(SAMPLE, id).map(({ name }) => name);
    expect(names('short')).toEqual(['Caro-Kann Defence', 'Advance Variation', 'Short Variation']);
    expect(names('caro-kann')).toEqual(['Caro-Kann Defence']);
  });
});

describe('nameWithin', () => {
  const advance = { name: 'Advance Variation' };
  const slav = [
    { name: 'Slav Defence' },
    { name: 'Pure Slav' },
    { name: 'Pure Slav: Alapin Variation' },
  ];

  it('drops a leading group the name is read within', () => {
    expect(nameWithin('Advance Variation: Tal Variation (4.h4)', [advance])).toBe(
      'Tal Variation (4.h4)',
    );
    // The study names each sub-line by its top group, not by its parent.
    expect(nameWithin('Pure Slav: Czech Variation', slav)).toBe('Czech Variation');
  });

  it('keeps a name whose group is elsewhere, or that only starts like one', () => {
    expect(nameWithin('Classical Variation: Karpov Variation', [advance])).toBe(
      'Classical Variation: Karpov Variation',
    );
    expect(nameWithin('Advance Variations', [advance])).toBe('Advance Variations');
    expect(nameWithin('Advance Variation', [advance])).toBe('Advance Variation');
  });
});

describe('captionName', () => {
  const path = [
    { name: 'Slav Defence' },
    { name: 'Pure Slav' },
    { name: 'Pure Slav: Alapin Variation' },
    { name: 'Pure Slav: Czech Variation' },
  ];

  it("drops the line's or its parent's group, which a phone's header shows", () => {
    expect(captionName('Pure Slav: Czech Variation: Bled Attack', path)).toBe('Bled Attack');
    expect(captionName('Pure Slav: Alapin Variation: Sharp', path)).toBe('Sharp');
  });

  it('keeps a group further up, which a phone shows nowhere', () => {
    expect(captionName('Pure Slav: Geller Gambit', path)).toBe('Pure Slav: Geller Gambit');
  });
});

describe('pathNames', () => {
  it('says each group once', () => {
    expect(
      pathNames([
        { name: 'Slav Defence' },
        { name: 'Pure Slav' },
        { name: 'Pure Slav: Alapin Variation' },
        { name: 'Pure Slav: Czech Variation' },
      ]),
    ).toEqual(['Slav Defence', 'Pure Slav', 'Alapin Variation', 'Czech Variation']);
  });
});

describe('lineVariation', () => {
  const names = (sans: string[]) =>
    lineVariation(SAMPLE, lineKeys(uciLine(...sans))).map(({ name }) => name);

  it("is the last position's variation, or the last one passed beyond the guide", () => {
    expect(names(MAIN)).toEqual(['Caro-Kann Defence']);
    expect(names(ADVANCE)).toEqual(['Caro-Kann Defence', 'Advance Variation']);
    expect(names([...ADVANCE, 'a6', 'Nf3'])).toEqual(['Caro-Kann Defence', 'Advance Variation']);
  });
});

/** The Slav's 1.d4 d5 2.c4 c6 3.Nc3 Nf6 4.e3 e6, which ends lines of the Slav and the Semi-Slav. */
const SLAV_END = 'rnbqkb1r/pp3ppp/2p1pn2/3p4/2PP4/2N1P3/PP3PPP/R1BQKBNR w KQkq -';

describe('lineVariationId at a line end reached from two variations', () => {
  // Each shipped end whose guide moves are played in two variations, and the
  // one a line in neither reads: the deeper, or of two as deep, the one listed first.
  it.each([
    ['slav', SLAV_END, 'semi-slav'],
    [
      'ruy-lopez',
      'r1bqkbnr/ppp2ppp/2np4/1B6/3QP3/5N2/PPP2PPP/RNB1K2R b KQkq -',
      'steinitz-defence',
    ],
    [
      'open-game',
      'r1bqk1nr/pppp1Qpp/2n5/2b1p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq -',
      'bishop-s-opening',
    ],
    [
      'queens-gambit',
      'r1bqkb1r/pp3ppp/2n1pn2/8/2BP4/2N2N2/PP3PPP/R1BQ1RK1 b kq -',
      'queen-s-gambit-accepted-rosenthal-defence',
    ],
    ['london', 'r1bq1rk1/pp3ppp/2n1pn2/2pp4/3P4/2PBPNP1/PP1N1PP1/R2QK2R b KQ -', 'main-line-bd6'],
    [
      'caro-kann',
      'r1bqkb1r/pp1npppp/2p5/8/3PQ3/5N2/PPP2PPP/R1B1KB1R b KQkq -',
      'classical-variation',
    ],
  ])('%s: a line that gets there another way reads %s', (id, end, deepest) => {
    const lesson = readShippedLesson(id);
    expect(impliedEnds(lesson).get(end)).toHaveLength(2);
    expect(lineVariationId(lesson, [end])).toBe(deepest);
  });

  it("keeps a guide move's own variation, from either side", () => {
    const slav = readShippedLesson('slav');
    const froms = [...guideMoves(slav)].filter(({ next }) => next === SLAV_END);
    expect(froms.map(({ entry }) => entry.variation).sort()).toEqual(['semi-slav', 'slav']);
    for (const { key, entry } of froms) {
      expect(lineVariationId(slav, [key, SLAV_END])).toBe(entry.variation);
    }
  });
});

describe('lineKeys', () => {
  it('keys the start and the position after each move', () => {
    const keys = lineKeys(uciLine('e4', 'c6'));
    expect(keys).toHaveLength(3);
    expect(keys[2]).toBe(keyAfter('e4', 'c6'));
    expect(keys[0]).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -');
  });
});
