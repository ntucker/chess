import { describe, expect, it } from '@jest/globals';

import { type Color, COLORS, keyPast, keyTurn, opposite } from '@/game/replay';
import type { PersonGames } from '@/profile/person';
import { LESSON_INDEX } from '@/resources/lesson';

import { candidateWords } from './candidateWords';
import {
  facingIds,
  type FacingGuides,
  type FacingMove,
  facingMoves,
  facingRows,
  facingSources,
  facingText,
  facingWords,
} from './facing';
import { type FacingParts, facingParts } from './facingPart';
import { guidance } from './guidance';
import { gameGuides, type GameGuides, shownLesson } from './guides';
import type { Lesson, LessonMove, Note, Uci } from './lesson';
import {
  keyAfter,
  readShippedFacing,
  readShippedLesson,
  uci,
  uciLine,
  withMoves,
} from './lesson.fixture';
import { guidePath, lessonIndex } from './openings';
import { guideLesson } from './openings.fixture';
import type { BoardIdea } from './mistakes';
import { asksShares, rowShares } from './rowShares';
import type { Candidate } from './select';
import { mostPlayedFirst } from './share';
import { againstPerson, lessonView, preview, withFacing } from './view';

const LINE = ['d4', 'd5', 'Bf4', 'c5', 'e3', 'Nc6'];

/** `lesson` with the move after `sans` changed by `edit`. */
const editMove = (lesson: Lesson, sans: string[], edit: Partial<LessonMove>) =>
  withMoves(lesson, keyAfter(...sans.slice(0, -1)), (moves) =>
    moves.map((move) => (move.uci === uci(...sans) ? { ...move, ...edit } : move)),
  );

const OPENED: Note = { text: 'You fight for the centre at once.' };
const PUNISHED: Note = {
  text: 'Queenside castling runs into your attack.',
  ideas: [{ type: 'mistake', move: uci(...LINE, 'Nf3') }],
};

/** White's London, whose guide ends after 3.e3 Nc6, and Black's answer to it, which goes on, with another of White's moves marked. */
const london = {
  ...guideLesson('london', 'white', LINE, ['d4', 'd5', 'Bf4', 'Nf6', 'e3']),
  title: 'London System',
};
const antiLondon = {
  ...editMove(
    editMove(
      editMove(
        guideLesson(
          'anti-london',
          'black',
          [...LINE, 'c3', 'Qb6'],
          [...LINE, 'Nf3', 'e5'],
          ['d4', 'd5', 'Bf4', 'c5', 'e4', 'dxe4'],
        ),
        ['d4', 'd5', 'Bf4', 'c5'],
        { notes: [OPENED] },
      ),
      LINE,
      { notes: [PUNISHED] },
    ),
    [...LINE, 'Nf3'],
    { mistake: {} },
  ),
  title: 'Anti-London',
  sources: [{ title: 'Anti-London', author: 'Someone', url: 'https://example.com/anti' }],
};
const lessons: readonly Lesson[] = [london, antiLondon];
const index = lessonIndex(lessons);

const facingIn = (
  parts: FacingParts,
  side: Color,
  line: readonly Uci[],
  at = index as FacingGuides['index'],
): FacingGuides => ({ index: at, path: guidePath(at, opposite(side), line), parts });

/** White's view after `sans`, with what Black's guide says. */
function viewOf(...sans: string[]) {
  const line = uciLine(...sans);
  const through = gameGuides(index, guidePath(index, 'white', line), lessons);
  const lesson = shownLesson(through, line.length)!;
  const own = lessonView({ lesson, through, line, ply: line.length, opponent: 1500 });
  const guides = facingIn(facingParts(lessons, index), 'white', line);
  return { own, lesson, through, view: withFacing(own, guides) };
}

const EXPLORE = {
  mode: 'explore',
  picking: false,
  switches: { auto: true, showMoves: true, showTraps: true },
} as const;

describe('withFacing', () => {
  it("says of the opponent's reply that their guide recommends it, and keeps their note apart", () => {
    const { view } = viewOf('d4', 'd5', 'Bf4');
    expect(view.facing?.moves).toEqual(
      new Map([[uci('d4', 'd5', 'Bf4', 'c5'), [{ title: 'Anti-London', says: 'recommends' }]]]),
    );
    const after = viewOf('d4', 'd5', 'Bf4', 'c5').view;
    expect(after.notes).toEqual([]);
    expect(after.facing?.notes.map(({ note, lesson }) => [note.text, lesson.title])).toEqual([
      [OPENED.text, 'Anti-London'],
    ]);
  });

  it("lists their guide's moves past the end of the learner's own, as moves alone", () => {
    const { view } = viewOf(...LINE);
    expect(view.candidates).toEqual([]);
    const rows = facingRows(view, view.candidates);
    expect(rows.map(({ san, under, facing, move }) => ({ san, under, facing, move }))).toEqual([
      // The learner's mistake first: that guide teaches its answer.
      {
        san: 'Nf3',
        under: "Black's guide: Anti-London",
        facing: true,
        move: { uci: 'g1f3' },
      },
      { san: 'c3', under: "Black's guide: Anti-London", facing: true, move: { uci: 'c2c3' } },
    ]);
    // Its heading says that the guide covers 4.c3 too.
    expect(facingWords(view.facing, [], rows)).toEqual(
      new Map([['g1f3', 'Anti-London punishes this']]),
    );
  });

  it("reads their opponent's mistake as a trap the learner can fall into", () => {
    const { view } = viewOf(...LINE);
    const [note] = view.facing!.notes;
    expect(note.note.ideas).toEqual([
      { type: 'trap', moves: ['g1f3', 'e7e5'], learnerFalls: true },
    ]);
    const hidden = guidance({
      ...EXPLORE,
      view,
      switches: { ...EXPLORE.switches, showTraps: false },
    });
    expect(hidden.playable).toEqual([]);
  });

  it('changes nothing else of the view, so nothing that decides reads it', () => {
    const { own, view } = viewOf('d4', 'd5', 'Bf4', 'c5');
    const { facing, ...rest } = view;
    expect(facing).toBeDefined();
    expect(rest).toEqual(own);
  });

  it('says nothing while the learner picks an opening, and before their guides load', () => {
    const { own: start } = viewOf('d4');
    const [picking] = start.through.path.steps;
    const through = {
      ...start.through,
      path: { ...start.through.path, steps: [picking, { ...picking, key: start.key }] },
    };
    const whilePicking = { ...start, through };
    const guides = facingIn(facingParts(lessons, index), 'white', start.line);
    expect(picking.picking).toBe(true);
    expect(withFacing(whilePicking, guides)).toBe(whilePicking);
    const at = viewOf(...LINE).own;
    expect(withFacing(at, undefined)).toBe(at);
    expect(withFacing(at, facingIn({}, 'white', at.line)).facing).toMatchObject({
      moves: new Map(),
      notes: [],
    });
  });

  it('keeps what it says beside the moves of a person played against', () => {
    const { own } = viewOf('d4', 'd5', 'Bf4');
    const line = own.line;
    const guessed = { guesses: [{ uci: 'c7c5', share: 0.6, level: 0.2 }], rating: 1500 } as const;
    const person = { name: 'ned_example', games: [] } as unknown as PersonGames;
    const against = againstPerson(own, 1500, person, { guessed });
    expect(against).not.toBe(own);
    const view = withFacing(against, facingIn(facingParts(lessons, index), 'white', line));
    expect(view.candidates).toBe(against.candidates);
    expect([...view.facing!.moves.keys()]).toEqual(['c7c5']);
  });
});

describe('guidance beside the other side', () => {
  const { view } = viewOf(...LINE);
  const rows = facingRows(view, []);
  const shown = (at: Partial<Parameters<typeof guidance>[0]> = {}) =>
    guidance({ ...EXPLORE, view, facingRows: rows, ...at });

  it('draws neither their moves nor their note at rest, and the note once pointed at', () => {
    expect(shown().drawnCandidates).toEqual([]);
    expect(shown().drawn).toEqual([]);
    const [{ note }] = view.facing!.notes;
    expect(shown({ pointed: note }).drawn.map(({ idea }) => idea.type)).toEqual(['trap']);
  });

  it('draws their moves for a piece picked up, and previews one with their notes on it', () => {
    expect(shown({ lifted: 'g1' }).drawnCandidates.map(({ san }) => san)).toEqual(['Nf3']);
    const back = viewOf('d4', 'd5', 'Bf4').view;
    const previewed = preview(back, { at: 'row', uci: 'c7c5' });
    expect(previewed).toMatchObject({ kind: 'candidate', notes: [{ note: OPENED }] });
  });

  it("draws their note on a previewed move where the learner's own draw nothing", () => {
    const { view: back, lesson } = viewOf('d4', 'd5', 'Bf4');
    const previewed = preview(back, { at: 'row', uci: 'c7c5' });
    if (previewed?.kind !== 'candidate') throw new Error('c7c5 is a candidate');
    const [theirs] = previewed.notes;
    const theirPlan: BoardIdea = { type: 'plan', side: 'black', routes: [] };
    const drawnWith = (own: BoardIdea) => {
      const notes = [
        { ...theirs, lesson, note: { text: 'Yours.', ideas: [own] } },
        { ...theirs, note: { text: 'Theirs.', ideas: [theirPlan] } },
      ];
      return shown({ view: back, preview: { ...previewed, notes } }).drawn.map(({ idea }) => idea);
    };
    expect(drawnWith({ type: 'evaluation', value: 'equal' })).toContain(theirPlan);
    const yourPlan: BoardIdea = { type: 'plan', side: 'white', routes: [] };
    expect(drawnWith(yourPlan)).toEqual([yourPlan]);
  });

  it('previews the move that enters their guide with its note, where they say nothing yet', () => {
    const { view: before } = viewOf('d4', 'd5', 'Bf4');
    const { guides } = before.facing!;
    const steps = guides.path.steps.map((step) => ({ ...step, picking: true }));
    const picking = withFacing(viewOf('d4', 'd5', 'Bf4').own, {
      ...guides,
      path: { ...guides.path, steps },
    });
    expect(picking.facing?.moves.size).toBe(0);
    expect(preview(picking, { at: 'row', uci: 'c7c5' })).toMatchObject({
      notes: [{ note: OPENED }],
    });
  });

  it('lists every move they say something of, and the three most played of those they only cover', () => {
    const only = (says: FacingMove['says']) => [{ title: 'Anti-London', says }];
    const moves = new Map([
      ['b1c3', only('punishes')],
      ...['g1f3', 'c2c3', 'h2h3', 'a2a3', 'b1d2'].map((uci) => [uci, only('covers')] as const),
    ]);
    const many = { ...view, facing: { ...view.facing!, moves } };
    const sans = (taken: readonly Candidate[]) => facingRows(many, taken).map(({ san }) => san);
    expect(sans([])).toEqual(['Nc3', 'Nf3', 'c3', 'h3']);
    expect(sans(facingRows(many, []).slice(1, 2))).toEqual(['Nc3', 'c3', 'h3', 'a3']);
  });

  it("puts each guide's most played moves first", () => {
    const part = facingParts(lessons, index)['anti-london'];
    const at = (title: string, ...ucis: Uci[]) => ({
      ...part,
      title,
      positions: { [view.key]: { variation: 'main', moves: ucis.map((uci) => ({ uci })) } },
    });
    const parts = [at('One', 'c2c3', 'h2h3', 'a2a3'), at('Two', 'g1f3', 'b1d2')];
    expect([...facingMoves(parts, view.key).keys()]).toEqual([
      'c2c3',
      'g1f3',
      'h2h3',
      'b1d2',
      'a2a3',
    ]);
  });

  it('previews a move only they have', () => {
    expect(preview(view, { at: 'row', uci: 'c2c3' })).toBeUndefined();
    expect(preview(view, { at: 'row', uci: 'c2c3' }, rows)).toMatchObject({
      candidate: { san: 'c3' },
    });
  });

  it('gives their rows no share but one asked for, and asks for none for them', () => {
    const list = {
      candidates: [],
      engineBest: undefined,
      stepRows: [],
      facingRows: rows,
      rare: [],
      rareShown: false,
      steps: undefined,
      shareTip: undefined,
      theirs: undefined,
    };
    expect(asksShares(rows)).toBe(false);
    expect(rowShares(list).rows.map(({ share }) => share)).toEqual([undefined, undefined]);
    const live = { shares: { c2c3: 0.4 }, source: { from: 'lichess', band: 1400 } } as const;
    expect(rowShares({ ...list, live }).rows.map(({ share }) => share)).toEqual([0, 0.4]);
  });

  it("doesn't say that their moves leave the learner's guide, which their heading says", () => {
    const { lesson } = viewOf(...LINE);
    const words = candidateWords({ lesson, index, view, learner: 'white', picking: false });
    expect(rows.map(words.offGuide.leadsTo)).toEqual([undefined, undefined]);
    expect(rows.map(words.inGuide.leadsTo)).toEqual([undefined, undefined]);
  });
});

describe('facingSources', () => {
  it("credits the other side's guide only where it says something", () => {
    const { view } = viewOf(...LINE);
    expect(facingSources(view.facing, view.ply, [])).toContain(antiLondon.sources[0]);
    expect(facingSources(undefined, view.ply, view.notes)).toEqual([]);
    // Where they say nothing yet, the note of a move pointed at.
    const { view: start } = viewOf('d4', 'd5');
    expect(facingSources(start.facing, 0, [])).toEqual([]);
    expect(facingSources(start.facing, 0, view.facing!.notes)).toEqual(antiLondon.sources);
  });
});

describe('a move the opportunity finder added', () => {
  it("is told apart from the guide's own recommendation, on any row", () => {
    // As Black against the Blackmar-Diemer, whose file books 4.h3 and the finder's 4.c4.
    const part = readShippedFacing('blackmar-diemer');
    const moves = facingMoves([part], keyAfter('e4', 'd5', 'd4', 'Nf6', 'e5', 'Ng4'));
    const { guides } = viewOf(...LINE).view.facing!;
    const words = facingWords({ guides, moves, notes: [] }, [], []);
    expect([words.get('h2h3'), words.get('c2c4')]).toEqual([
      'Blackmar-Diemer Gambit recommends this',
      'Blackmar-Diemer Gambit lists this as an opportunity',
    ]);
  });
});

describe('facingWords', () => {
  const { view } = viewOf(...LINE);
  const facing = view.facing!;
  const rows = facingRows(view, []);
  const COVERS = 'Anti-London covers this';

  it("says that a guide only covers a move on Stockfish's rows, not on the learner's guides'", () => {
    expect(facingWords(facing, [], []).get('c2c3')).toBe(COVERS);
    expect(facingWords(facing, rows, []).get('c2c3')).toBeUndefined();
  });

  it('says it too where the heading stands for several guides', () => {
    const moves = new Map([
      ...facing.moves,
      ['h2h3', [{ title: 'Slav', says: 'covers' }] as const],
    ]);
    const several = { ...view, facing: { ...facing, moves } };
    const both = facingRows(several, []);
    expect(new Set(both.map(({ under }) => under))).toEqual(new Set(["Black's guides"]));
    const words = facingWords(several.facing, [], both);
    expect([words.get('c2c3'), words.get('h2h3')]).toEqual([COVERS, 'Slav covers this']);
  });
});

describe('facingText', () => {
  it('names each guide by what it says, those that agree together', () => {
    expect(
      facingText([
        { title: 'Slav Defence', says: 'recommends' },
        { title: 'Anti-London', says: 'recommends' },
        { title: "King's Indian Defence", says: 'warns' },
      ]),
    ).toBe("Slav Defence and Anti-London recommend this; King's Indian Defence warns against this");
  });
});

describe('the shipped lessons, from both sides', () => {
  const shipped = Object.keys(LESSON_INDEX).map(readShippedLesson);
  const byId = Object.fromEntries(shipped.map((lesson) => [lesson.id, lesson]));
  const parts = Object.fromEntries(shipped.map(({ id }) => [id, readShippedFacing(id)]));

  it('goes on after every move of the reader’s that the lesson goes on after', () => {
    const cut = Object.values(parts).flatMap(({ id, side, positions }) =>
      Object.entries(positions).flatMap(([key, { moves }]) =>
        keyTurn(key) === side
          ? []
          : moves
              .map(({ uci }) => keyPast(key, uci))
              .filter((next) => next in byId[id].positions && !(next in positions)),
      ),
    );
    expect(cut).toEqual([]);
    // A move none of their guides have, where they are still picking one.
    expect(parts['open-game'].positions).toHaveProperty([keyAfter('e4', 'e5', 'Qh5')]);
  });

  it('has the lesson’s moves, most played first, and its notes in each part', () => {
    for (const part of Object.values(parts)) {
      const lesson = byId[part.id];
      const differ = Object.entries(part.positions).filter(
        ([key, { variation, moves, notes }]) =>
          variation !== lesson.positions[key].variation ||
          moves.map((move) => move.uci).join() !==
            [...lesson.positions[key].moves]
              .sort(mostPlayedFirst)
              .map((move) => move.uci)
              .join() ||
          JSON.stringify(notes) !== JSON.stringify(lesson.positions[key].notes),
      );
      expect({ id: part.id, differ }).toEqual({ id: part.id, differ: [] });
    }
  });

  /**
   * One line to each position both sides' guides have, by moves of either's; then on by the other
   * side's until its part ends, first moves first.
   */
  function linesOf(side: Color): Uci[][] {
    const own = shipped.filter((lesson) => lesson.side === side);
    const others = Object.values(parts).filter((part) => part.side !== side);
    const start = guidePath(LESSON_INDEX, side, []).steps[0].key;
    const seen = new Set([start]);
    const lines: Uci[][] = [];
    const queue: { key: string; line: Uci[] }[] = [{ key: start, line: [] }];
    for (let at = queue.shift(); at; at = queue.shift()) {
      const { key, line } = at;
      const facing = others.some((part) => key in part.positions);
      if (facing) lines.push(line);
      if (line.length > 14) continue;
      const moves = [...own, ...others].flatMap(
        ({ positions }) => positions[key]?.moves.map((move) => move.uci) ?? [],
      );
      for (const move of new Set(moves)) {
        const next = keyPast(key, move);
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push({ key: next, line: [...line, move] });
      }
    }
    return lines;
  }

  it.each(COLORS)(
    'shows %s every seventh position without an error, by the guides it loads there, each row once and under a name',
    (side) => {
      const lines = linesOf(side);
      expect(lines.length).toBeGreaterThan(1000);
      // Every seventh, so that the sweep takes seconds.
      let shown = 0;
      for (const line of lines.filter((_, n) => n % 7 === 0)) {
        const path = guidePath(LESSON_INDEX, side, line);
        const through: GameGuides = gameGuides(LESSON_INDEX, path, shipped);
        const lesson = shownLesson(through, line.length)!;
        const own = lessonView({ lesson, through, line, ply: line.length, opponent: 1500 });
        const guides = facingIn(parts, side, line, LESSON_INDEX);
        const view = withFacing(own, guides);
        if (!view.facing) continue;
        shown++;
        const loaded = Object.fromEntries(
          facingIds(guides.path, path).map((id) => [id, parts[id]]),
        );
        const { facing } = withFacing(own, facingIn(loaded, side, line, LESSON_INDEX));
        expect([facing?.moves, facing?.notes]).toEqual([view.facing.moves, view.facing.notes]);
        const rows = facingRows(view, view.candidates);
        const all = [...view.candidates, ...rows].map(({ move }) => move.uci);
        expect(new Set(all).size).toBe(all.length);
        expect(rows.every(({ under, move }) => under && Object.keys(move).join() === 'uci')).toBe(
          true,
        );
        const words = candidateWords({
          lesson,
          index: LESSON_INDEX,
          view,
          learner: side,
          picking: false,
        });
        for (const row of rows) {
          words.inGuide.leadsTo(row);
          preview(view, { at: 'row', uci: row.move.uci }, rows);
        }
        for (const { note } of view.facing.notes)
          for (const idea of note.ideas ?? [])
            if (idea.type === 'trap') {
              const here = keyTurn(view.key) === side;
              expect(idea.learnerFalls).toBe(here);
            }
      }
      expect(shown).toBeGreaterThan(100);
    },
  );
});
