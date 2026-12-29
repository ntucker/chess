import { describe, expect, it } from '@jest/globals';

import { makeUci } from 'chessops/util';

import { parsePositionKey } from '@/game/replay';
import { personLesson } from '@/profile/lesson';
import { game } from '@/profile/profile.fixture';

import type { Lesson, LessonMove, PositionKey, Risk } from './lesson';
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
import { BC5 } from './opportunityGuide.fixture';
import {
  ALWAYS_LISTED,
  bookLabel,
  candidates,
  captionName,
  engineCandidates,
  entryWithMoves,
  explorerBand,
  FEWEST_RARE,
  guideMove,
  guideMoveVariation,
  lineKeys,
  lineLeft,
  lineVariation,
  lineVariationId,
  mainCandidate,
  nameWithin,
  opponentBand,
  pathNames,
  RARE_SHARE,
  rowVariation,
  shareSource,
  variationPath,
} from './select';

const ucis = (lesson: Lesson, key: string, band: number | undefined) =>
  candidates([lesson], key, band).map(({ move }) => move.uci);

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

  it("lists the study's safe choice before its sharp one, with the real shares", () => {
    const tennison = readShippedLesson('tennison-gambit');
    const fourth = keyAfter('e4', 'd5', 'Nf3', 'dxe4', 'Ng5', 'Nf6');
    const rows = candidates([tennison], fourth, 3);
    expect(rows.map(({ san, move }) => [san, move.risk])).toEqual([
      ['Bc4', 'safe'],
      ['d3', 'sharp'],
      ['Nc3', undefined],
    ]);
    expect(rows[0].share).toBeLessThan(rows[1].share!);
    expect(mainCandidate(rows)?.san).toBe('Bc4');
  });

  /** The sample taught to White, whose move `key` is: only the learner has book moves. */
  const forWhite: Lesson = { ...SAMPLE, side: 'white' };
  /** Its first moves as book moves with these risks, in the file's order. */
  const rated = (risks: readonly (Risk | undefined)[]) =>
    withMoves(forWhite, key, (moves) =>
      moves.map((move, i) => ({ ...move, book: i < risks.length, risk: risks[i] })),
    );

  it('goes by the games where the study leaves a book move unrated, and among equal risks', () => {
    expect(ucis(rated(['sharp', 'safe']), key, 2)[0]).toBe('e4d5');
    expect(ucis(rated(['safe', undefined]), key, 0)[0]).toBe('e4d5');
    expect(ucis(rated(['safe', 'safe']), key, 0)[0]).toBe('e4d5');
  });

  it('lists the safer of two rated book moves first without a band', () => {
    const byRisk = ['e4d5', 'e4e5', 'b1c3', 'b1d2'];
    expect(ucis(rated(['sharp', 'safe']), key, undefined)).toEqual(byRisk);
  });

  it('goes by the games where fewer than two book moves are rated', () => {
    const lastRated = (book: true | undefined) =>
      withMoves(forWhite, key, (moves) =>
        moves.map((move, i) =>
          i === moves.length - 1
            ? { ...move, book, risk: 'sharp' as const }
            : { ...move, book: undefined, risk: undefined },
        ),
      );
    const byGames = ['e4e5', 'e4d5', 'b1c3', 'b1d2'];
    expect(ucis(lastRated(undefined), key, 2)).toEqual(byGames);
    expect(ucis(lastRated(true), key, 2)).toEqual(byGames);
  });

  it("gives each move its share of the band's games, and what its row shows", () => {
    const [advance] = candidates([SAMPLE], key, 2);
    expect(advance).toMatchObject({
      san: 'e5',
      from: 'e4',
      to: 'e5',
      next: keyAfter(...MAIN, 'e5'),
    });
    expect(advance.share).toBeCloseTo(960 / (960 + 820 + 690 + 280));
  });

  it("names the Maia network that estimates the shares where too few of the band's games reach", () => {
    const { moves, ...entry } = SAMPLE.positions[key];
    const thin: Lesson = {
      ...SAMPLE,
      positions: {
        ...SAMPLE.positions,
        [key]: {
          ...entry,
          games: [20, 500, 20, 500, 20],
          moves: moves.map((move) => ({ ...move, estimate: [0.1, 0.1, 0.25, 0.1, 0.1] })),
        },
      },
    };
    const from = (band: number) => {
      const [{ share, sharedBy }] = candidates([thin], key, band);
      return [share, sharedBy];
    };
    // Bands 1000, 1400 and 1800, by the network trained nearest each one's middle.
    expect(from(0)).toEqual([0.1, { from: 'maia', rating: 1100 }]);
    expect(from(2)).toEqual([0.25, { from: 'maia', rating: 1500 }]);
    expect(from(4)).toEqual([0.1, { from: 'maia', rating: 1900 }]);
    // The bands between have games enough, so they count them.
    expect(candidates([thin], key, 3).every(({ sharedBy }) => sharedBy === undefined)).toBe(true);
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
    expect(candidates([partly], key, 2).at(-1)!.share).toBeUndefined();

    const none = withMoves(SAMPLE, key, (moves) =>
      moves.map((move) => ({ ...move, games: undefined })),
    );
    expect(ucis(none, key, 2)).toEqual(['e4e5', 'e4d5', 'b1c3', 'b1d2']);
    expect(candidates([none], key, 2).map(({ share }) => share)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("keeps the file's order without a band where a book move is unrated or there is no choice", () => {
    const inFile = ['e4e5', 'e4d5', 'b1c3', 'b1d2'];
    expect(ucis(SAMPLE, key, undefined)).toEqual(inFile);
    expect(ucis(rated(['sharp', 'safe', undefined]), key, undefined)).toEqual(inFile);
  });

  it('names castling by its king move', () => {
    const [castles] = candidates(
      [SAMPLE],
      keyAfter(...MAIN, 'e5', 'Bf5', 'Nf3', 'e6', 'Be2', 'c5'),
      2,
    );
    expect(castles).toMatchObject({ san: 'O-O', from: 'e1', to: 'g1', move: { uci: 'e1g1' } });
  });

  it('is empty at a guide end and beyond the guide', () => {
    expect(
      candidates(
        [SAMPLE],
        keyAfter(...MAIN, 'e5', 'c5', 'dxc5', 'Nc6', 'Nf3', 'Bg4', 'Bb5', 'Qa5+'),
        2,
      ),
    ).toEqual([]);
    expect(candidates([SAMPLE], keyAfter('e4', 'e5'), 2)).toEqual([]);
  });

  it('keeps the variation it is played in for a move that ends its line', () => {
    const { [key]: entry } = SAMPLE.positions;
    expect(guideMoveVariation(SAMPLE, entry, keyAfter(...MAIN, 'Bc4'))).toBe(entry.variation);
  });
  describe('of several guides', () => {
    const guide = (id: string, moves: readonly LessonMove[]): Lesson => ({
      ...withMoves(SAMPLE, keyAfter(...MAIN), () => [...moves]),
      id,
      title: id,
    });
    const counted = (san: string, games: number, extra: Partial<LessonMove> = {}): LessonMove => ({
      uci: uciLine(...MAIN, san).at(-1)!,
      games: [games, games, games, games, games],
      ...extra,
    });
    /** Each row: its move, its share of the games in percent, and the guides it goes under or names. */
    const listed = (side: Lesson['side'], ...guides: readonly Lesson[]) =>
      candidates(
        guides.map((one) => ({ ...one, side })),
        keyAfter(...MAIN),
        0,
      ).map(({ san, share, under, named }) => [
        san,
        Math.round((share ?? 0) * 100),
        ...(under ? [under] : []),
        ...(named ?? []),
      ]);

    it("groups the learner's by the guide that plays them, after those several play", () => {
      const book = { book: true };
      const wide = guide('wide', [
        counted('e5', 50, book),
        counted('Nc3', 30, book),
        counted('exd5', 15),
        counted('Nd2', 5),
      ]);
      const narrow = guide('narrow', [counted('e5', 6, book), counted('exd5', 4, book)]);
      const listing = guide('listing', [counted('Nc3', 1), counted('f3', 1)]);
      expect(listed('white', listing, wide, narrow)).toEqual([
        ['e5', 50, 'Shared', 'wide', 'narrow'],
        // The guide with the fewest moves leads, of those that play one of their own.
        ['exd5', 15, 'narrow'],
        ['Nc3', 30, 'wide'],
        ['Nd2', 5, 'wide'],
        ['f3', 50, 'listing'],
      ]);
      expect(listed('white', wide)[0]).toEqual(['e5', 50]);
    });

    it("keeps a guide's safe move before its sharp one, though another guide lists the sharp one", () => {
      const sharp = guide('sharp', [counted('Nd2', 9)]);
      const both = guide('both', [
        counted('Nd2', 9, { book: true, risk: 'sharp' }),
        counted('Nc3', 1, { book: true, risk: 'safe' }),
      ]);
      const rows = candidates(
        [sharp, both].map((one) => ({ ...one, side: 'white' as const })),
        keyAfter(...MAIN),
        0,
      );
      expect(rows.map(({ san }) => san)).toEqual(['Nc3', 'Nd2']);
      expect(mainCandidate(rows)?.san).toBe('Nc3');
    });

    it('looks first at the most played of the moves the guides play', () => {
      const book = { book: true };
      const gambit = guide('gambit', [counted('Nd2', 6, book), counted('Nc3', 94)]);
      const game = guide('game', [counted('exd5', 69, book), counted('e5', 25), counted('Nd2', 6)]);
      const rows = candidates(
        [gambit, game].map((one) => ({ ...one, side: 'white' as const })),
        keyAfter(...MAIN),
        0,
      );
      expect(rows.find(({ move }) => move.book)).toMatchObject({ san: 'Nd2', under: 'gambit' });
      expect(mainCandidate(rows)).toMatchObject({ san: 'exd5', under: 'game' });
    });

    it("lists the opponent's once, the most played first, each with its guide or as shared", () => {
      const more = guide('more', [counted('e5', 60), counted('Nc3', 40)]);
      const fewer = guide('fewer', [counted('Nc3', 8), counted('exd5', 2)]);
      expect(listed('black', fewer, more)).toEqual([
        ['e5', 60, 'more'],
        ['Nc3', 40, 'Shared'],
        ['exd5', 20, 'fewer'],
      ]);
      const other = guide('other', [counted('Nd2', 1)]);
      expect(listed('black', fewer, more, other)).toContainEqual([
        'Nc3',
        40,
        'Shared',
        'fewer',
        'more',
      ]);
    });

    it("shows one guide's estimates alone beside the counts, as two guides' can differ", () => {
      const estimated = (id: string, games: number, shares: Record<string, number>) => {
        const moves = Object.entries(shares).map(([san, share]) =>
          counted(san, 1, { estimate: Array(5).fill(share) }),
        );
        const lesson = guide(id, moves);
        const entry = { ...lesson.positions[key], games: Array(5).fill(games) };
        return { ...lesson, positions: { ...lesson.positions, [key]: entry } };
      };
      const first = estimated('first', 40, { e5: 0.3, Nc3: 0.2 });
      const second = estimated('second', 60, { e5: 0.4, exd5: 0.1 });
      const shares = (...guides: readonly Lesson[]) =>
        Object.fromEntries(candidates(guides, key, 0).map(({ san, share }) => [san, share]));
      expect(shares(first, second)).toEqual({ e5: 0.4, exd5: 0.1, Nc3: undefined });
      const counting = guide('counting', [counted('Nd2', 3)]);
      expect(shares(first, counting)).toMatchObject({ e5: 0.3, Nc3: 0.2, Nd2: expect.any(Number) });
    });
  });

  describe('rare moves', () => {
    const rareOnes = (lesson: Lesson, at: PositionKey, band: number | undefined) =>
      candidates([lesson], at, band)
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
      expect(candidates([short], key, 2)).toHaveLength(ALWAYS_LISTED);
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
  it("lists Stockfish's moves as rows of its own, best first, skipping lines without a move", () => {
    const rows = engineCandidates(keyAfter('e4', 'c6', 'Qh5'), [
      { uci: 'g8f6', evaluation: { score: 0.5, pawns: -1.5 } },
      { uci: 'd7d5', evaluation: { score: 0.5, pawns: -1.1 } },
      { evaluation: { score: 0.5, pawns: -1 } },
    ]);
    expect(rows.map(({ san, engine }) => [san, engine])).toEqual([
      ['Nf6', true],
      ['d5', true],
    ]);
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
    const [row] = engineCandidates(keys.at(-1)!, [{ uci, evaluation: { score: 0.5, pawns: 0 } }]);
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

describe('bookLabel', () => {
  it("labels an opened opportunity's move the book doesn't play as the opportunity's", () => {
    expect(bookLabel({ uci: 'e2e4', guided: true })).toBe('opportunity');
    expect(bookLabel({ uci: 'e2e4' })).toBeUndefined();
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

describe('lineLeft', () => {
  it("says where a line leaves a person's games", () => {
    const stafford = readShippedLesson('stafford');
    const his = personLesson(
      stafford,
      ['Be2', 'Be2'].map((san) => game('white', ...BC5, san)),
    );
    const left = (lesson: Lesson, ...sans: string[]) => {
      const line = uciLine(...sans);
      const keys = lineKeys(line);
      return lineLeft(
        lesson,
        line.map((uci, ply) => ({ from: keys[ply], uci })),
      );
    };
    expect(left(his, ...BC5, 'Be2')).toBeUndefined();
    expect(left(his, ...BC5, 'Bg5')).toEqual({ games: 2 });
    // The learner's own move left them, or nobody's games are counted.
    expect(left(his, 'e4', 'c5', 'Nf3')).toBeUndefined();
    expect(left(stafford, ...BC5, 'Bg5')).toBeUndefined();
  });
});
