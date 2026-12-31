import { describe, expect, it } from '@jest/globals';

import type { PositionKey } from './lesson';
import type { BoardNote } from './mistakes';
import { HOLD_MS, type Peek, type PeekAction, peekReducer, sameOpportunity } from './peek';

const HERE = 'here' as PositionKey;
const THERE = 'there' as PositionKey;
const PLAN: BoardNote = { text: 'A plan.' };
const STRUCTURE: BoardNote = { text: 'A structure.' };
const ROW = { at: 'row', uci: 'c7c6' } as const;
const DRAG = { at: 'drag', from: 'c7', to: 'c6' } as const;
const OTHER = { at: 'row', uci: 'e7e6' } as const;
const THIRD = { at: 'row', uci: 'd7d5' } as const;
type Row = typeof ROW | typeof OTHER | typeof THIRD;
const SETUP_AT = 'setup' as PositionKey;
const SETUP = {
  at: 'opportunity',
  preview: { kind: 'setup', at: SETUP_AT, mistake: 'f1d3', mates: false },
} as const;
/** The same set-up, from a row rendered again. */
const SAME_SETUP = { at: 'opportunity', preview: { ...SETUP.preview } } as const;

type Pointing = Extract<Peek, { kind: 'point' }>;
type Playing = Extract<Peek, { kind: 'play' }>;

const pointing = (more: Partial<Pointing> = {}): Peek => ({ kind: 'point', key: HERE, ...more });
const playing = (more: Partial<Playing> = {}): Peek => ({
  kind: 'play',
  key: HERE,
  candidate: ROW,
  note: PLAN,
  played: PLAN,
  from: ROW,
  step: 1,
  auto: true,
  ...more,
});

const reduce = (peek: Peek | undefined, ...actions: PeekAction[]) =>
  actions.reduce(peekReducer, peek);

describe('peekReducer', () => {
  it.each<[string, Peek | undefined, PeekAction[], Peek | undefined]>([
    [
      'a row previews its candidate',
      undefined,
      [{ type: 'candidate', key: HERE, candidate: ROW }],
      pointing({ candidate: ROW }),
    ],
    [
      "a row's preview stays when the pointer moves into the card",
      undefined,
      [
        { type: 'candidate', key: HERE, candidate: ROW },
        { type: 'note', key: HERE, note: PLAN },
      ],
      pointing({ candidate: ROW, note: PLAN }),
    ],
    [
      'a drag over no candidate drops the candidate but keeps the note',
      pointing({ candidate: ROW, note: PLAN }),
      [{ type: 'candidate', key: HERE }],
      pointing({ note: PLAN }),
    ],
    [
      'pointing at a candidate drops the note',
      pointing({ note: PLAN }),
      [{ type: 'candidate', key: HERE, candidate: DRAG }],
      pointing({ candidate: DRAG }),
    ],
    [
      'the pointer leaving a note unpoints it, keeping the candidate',
      pointing({ candidate: ROW, note: PLAN }),
      [{ type: 'leaveNote', key: HERE, note: PLAN }],
      pointing({ candidate: ROW }),
    ],
    [
      'the pointer leaving another note keeps the one pointed at by keyboard focus',
      pointing({ note: PLAN }),
      [{ type: 'leaveNote', key: HERE, note: STRUCTURE }],
      pointing({ note: PLAN }),
    ],
    [
      "an opportunity row previews its set-up, leaving the card's note, until the list is left",
      pointing({ note: PLAN }),
      [{ type: 'candidate', key: HERE, candidate: SETUP }],
      pointing({ candidate: SETUP }),
    ],
    [
      'leaving ends pointing',
      pointing({ candidate: ROW, note: PLAN }),
      [{ type: 'leave' }],
      undefined,
    ],
    [
      'pointing in a new position starts afresh',
      pointing({ key: THERE, candidate: ROW, note: PLAN }),
      [{ type: 'note', key: HERE, note: STRUCTURE }],
      pointing({ note: STRUCTURE }),
    ],
    [
      'a playback starts from the candidate pointed at, at its first board',
      pointing({ candidate: ROW, note: PLAN }),
      [{ type: 'play', key: HERE, note: PLAN }],
      playing({ step: 0 }),
    ],
    [
      'pointing while an idea plays leaves the playback and its candidate as they are',
      playing(),
      [
        { type: 'candidate', key: HERE, candidate: DRAG },
        { type: 'note', key: HERE, note: STRUCTURE },
      ],
      playing({ candidate: DRAG, note: STRUCTURE }),
    ],
    [
      'leaving does not stop a playback',
      playing(),
      [{ type: 'leave' }],
      playing({ candidate: undefined, note: undefined }),
    ],
    [
      'stopping returns to what is pointed at now',
      playing(),
      [{ type: 'candidate', key: HERE, candidate: DRAG }, { type: 'stop' }],
      pointing({ candidate: DRAG }),
    ],
    [
      'a note let go while another note plays is not pointed at once it stops',
      pointing({ note: PLAN }),
      [
        { type: 'play', key: HERE, note: PLAN },
        { type: 'note', key: HERE, note: STRUCTURE },
        { type: 'play', key: HERE, note: STRUCTURE },
        { type: 'stop' },
        { type: 'leaveNote', key: HERE, note: STRUCTURE },
      ],
      pointing(),
    ],
    [
      "a second playback plays from the first one's candidate",
      playing(),
      [
        { type: 'candidate', key: HERE, candidate: DRAG },
        { type: 'play', key: HERE, note: STRUCTURE },
      ],
      playing({ candidate: DRAG, note: undefined, played: STRUCTURE, step: 0 }),
    ],
    ['a playback steps by itself', playing(), [{ type: 'step' }], playing({ step: 2 })],
    [
      'stepping it by hand stops it stepping by itself',
      playing(),
      [{ type: 'goto', step: 0 }],
      playing({ step: 0, auto: false }),
    ],
    [
      'stopping returns to the pointing it started from',
      playing(),
      [{ type: 'stop' }],
      pointing({ candidate: ROW, note: PLAN }),
    ],
    [
      'stepping without a playback does nothing',
      pointing({ note: PLAN }),
      [{ type: 'step' }],
      pointing({ note: PLAN }),
    ],
    [
      'stopping a note played without pointing at it leaves no note pointed',
      pointing({ candidate: ROW }),
      [{ type: 'play', key: HERE, note: PLAN }, { type: 'stop' }],
      pointing({ candidate: ROW }),
    ],
  ])('%s', (_, peek, actions, expected) => {
    expect(reduce(peek, ...actions)).toEqual(expected);
  });

  it('keeps the same state when pointing changes nothing, so nothing re-renders', () => {
    const peek = pointing({ candidate: ROW });
    expect(peekReducer(peek, { type: 'candidate', key: HERE, candidate: { ...ROW } })).toBe(peek);
    const setup = pointing({ candidate: SETUP });
    expect(peekReducer(setup, { type: 'candidate', key: HERE, candidate: SAME_SETUP })).toBe(setup);
    expect(peekReducer(undefined, { type: 'candidate', key: HERE })).toBeUndefined();
  });

  it('points anew at a set-up whose reply or mate became known, since it draws more', () => {
    const setup = pointing({ candidate: SETUP });
    for (const known of [{ reply: 'f5d3' }, { mates: true }]) {
      const candidate = { at: 'opportunity', preview: { ...SETUP.preview, ...known } } as const;
      expect(peekReducer(setup, { type: 'candidate', key: HERE, candidate })).toEqual(
        pointing({ candidate }),
      );
    }
  });

  it('tells guide rows apart by the moves they draw', () => {
    const preview = { kind: 'guideRow', at: SETUP_AT, reply: 'f1d3', mistake: true } as const;
    const row = pointing({ candidate: { at: 'opportunity', preview } });
    const same = { at: 'opportunity', preview: { ...preview } } as const;
    expect(peekReducer(row, { type: 'candidate', key: HERE, candidate: same })).toBe(row);
    for (const other of [{ led: 'c8f5' }, { answer: 'c8d7' }, { mistake: false }]) {
      const candidate = { at: 'opportunity', preview: { ...preview, ...other } } as const;
      expect(peekReducer(row, { type: 'candidate', key: HERE, candidate })).toEqual(
        pointing({ candidate }),
      );
    }
  });

  it('keeps a piece the board selected while the panel is pointed at and left', () => {
    const select: PeekAction = { type: 'select', key: HERE, selected: 'g8' };
    const selected = reduce(undefined, select);
    expect(selected).toEqual(pointing({ selected: 'g8' }));
    expect(peekReducer(selected, select)).toBe(selected);
    // A row's preview points meanwhile, and leaving the panel ends only that.
    const row = reduce(selected, { type: 'candidate', key: HERE, candidate: ROW });
    expect(row).toEqual(pointing({ candidate: ROW, selected: 'g8' }));
    expect(reduce(row, { type: 'note', key: HERE, note: PLAN }, { type: 'leave' })).toEqual(
      pointing({ selected: 'g8' }),
    );
    // A playback keeps it too, and the board lets it go.
    expect(reduce(row, { type: 'play', key: HERE, note: PLAN }, { type: 'stop' })).toEqual(
      pointing({ candidate: ROW, selected: 'g8' }),
    );
    expect(peekReducer(selected, { type: 'leave' })).toBe(selected);
    expect(reduce(selected, { type: 'select', key: HERE })).toEqual(pointing());
  });

  describe('rows crossed on the way to the idea card', () => {
    const row = (candidate: Row, time: number): PeekAction => ({
      type: 'candidate',
      key: HERE,
      candidate,
      time,
    });
    const card = (time: number): PeekAction => ({ type: 'card', key: HERE, time });
    const pointed = (...actions: PeekAction[]) => reduce(undefined, ...actions)?.candidate;

    it.each<[string, PeekAction[], Row]>([
      [
        'a row held, then others crossed quickly: the card returns to the held row',
        [row(ROW, 0), row(OTHER, HOLD_MS), row(THIRD, HOLD_MS + 40), card(HOLD_MS + 80)],
        ROW,
      ],
      [
        'the row pointed at last, if held: the card keeps it',
        [row(ROW, 0), row(OTHER, HOLD_MS), card(2 * HOLD_MS)],
        OTHER,
      ],
      [
        'a row crossed before the one held is not held',
        [row(ROW, 0), row(OTHER, 40), row(THIRD, 40 + HOLD_MS), card(40 + HOLD_MS + 10)],
        OTHER,
      ],
    ])('%s', (_, actions, expected) => {
      expect(pointed(...actions)).toEqual(expected);
    });

    it('points at each row at once, however quickly the pointer crosses them', () => {
      expect(pointed(row(ROW, 0), row(OTHER, 10))).toEqual(OTHER);
    });

    it('changes nothing when no row was held, or the card is reached in another position', () => {
      const crossed = reduce(undefined, row(ROW, 0), row(OTHER, 10));
      expect(peekReducer(crossed, card(20))).toBe(crossed);
      const held = reduce(undefined, row(ROW, 0), row(OTHER, HOLD_MS), row(THIRD, HOLD_MS + 10));
      expect(peekReducer(held, { type: 'card', key: THERE, time: HOLD_MS + 20 })).toBe(held);
    });

    it('holds a row the mouse points at once it is pressed or focused', () => {
      const pressed = reduce(undefined, row(ROW, 0), row(OTHER, HOLD_MS), {
        type: 'candidate',
        key: HERE,
        candidate: OTHER,
      });
      expect(peekReducer(pressed, card(HOLD_MS + 10))?.candidate).toEqual(OTHER);
    });

    it('forgets the rows held once the preview ends', () => {
      const cleared = reduce(
        undefined,
        row(ROW, 0),
        row(OTHER, HOLD_MS),
        { type: 'candidate', key: HERE },
        row(THIRD, 2 * HOLD_MS),
      );
      expect(peekReducer(cleared, card(2 * HOLD_MS + 10))).toBe(cleared);
    });

    it('returns to the held row behind a playback, which goes on', () => {
      const peek = reduce(
        playing(),
        row(OTHER, 0),
        row(THIRD, HOLD_MS),
        row(ROW, HOLD_MS + 10),
        card(HOLD_MS + 20),
      );
      expect(peek).toMatchObject({ kind: 'play', candidate: OTHER, step: 1 });
    });
  });
});

describe('sameOpportunity', () => {
  it('tells a list row from a guide row, whatever they draw', () => {
    const setup = { kind: 'setup', at: HERE, mistake: 'e7e5', mates: false } as const;
    const guideRow = { kind: 'guideRow', at: HERE, reply: 'e7e5', mistake: false } as const;
    expect(sameOpportunity(setup, { ...setup })).toBe(true);
    expect(sameOpportunity(guideRow, { ...guideRow })).toBe(true);
    expect(sameOpportunity(setup, guideRow)).toBe(false);
    // Another way there is another walk.
    expect(sameOpportunity(setup, { ...setup, route: ['g1f3'] })).toBe(false);
  });
});
