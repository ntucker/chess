// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act, startTransition } from 'react';
import { createRoot } from 'react-dom/client';

import { lastStep, numberedMove } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { lineKeys } from '@/lesson/select';
import type { SetupPreview } from '@/lesson/view';
import { keyAfter, readShippedLesson, uciLine } from '@/lesson/lesson.fixture';
import { allOpportunities, lessonOpportunities } from '@/lesson/opportunities';
import { lessonRows, type OpportunityRow } from '@/lesson/opportunityList';
import { guidePlace, opportunityGuide } from '@/lesson/opportunityGuide';
import { BC5, START, withoutStoredLines } from '@/lesson/opportunityGuide.fixture';
import { rowFamily } from '@/opportunity/families';
import { estimatedSetup, type SavedSetup } from '@/opportunity/saved';
import type { Setup } from '@/opportunity/setups';
import { personLesson } from '@/profile/lesson';
import { game, NED } from '@/profile/profile.fixture';
import { positionHash, UNTOUCHED } from '@/progress/progress';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { type OpenedOpportunity, STOPPED_SHORT } from './OpportunityGuide';
import {
  type FinderProps,
  type OpenOpportunity,
  OpportunityPlaceholder,
  type SavedProps,
} from './OpportunityList';
import { OpportunityPanel } from './OpportunityPanel';
import { pointer, press } from './pointing.fixture';

// Its font needs Expo's asset registry too.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
/** The lessons the list asks for. */
let mockAsked: readonly string[] = [];
jest.mock('@/resources/lesson', () => ({
  useLessonsLoading: (ids: readonly string[]) => {
    mockAsked = ids;
  },
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SHIPPED = readShippedLesson('stafford');
/** The Stafford as a lesson imported before set-ups stored their lines: rows without guides. */
const STAFFORD = withoutStoredLines(SHIPPED);
/** The 1400 band, which the finder's limits were tuned at. */
const BAND = 2;
/**
 * The board after 3...Nc6: the pawn it gives is behind the board, so set-ups
 * rank as they pay from there, and every row is ahead.
 */
const BOARD = uciLine('e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6');

type Props = Parameters<typeof OpportunityPanel>[0];
/** An opened guide as Explore shows it. */
type OpenedGuide = Extract<OpenedOpportunity, { shown: 'all' }>;

/** A set-up estimate run from the board's position and done, with nothing found. */
const DONE: FinderProps = {
  run: { running: false },
  found: { lesson: STAFFORD, setups: [] },
  from: 'here',
  source: { from: 'maia', rating: 1500 },
  onFind: () => {},
  onSave: () => {},
};

/** Nothing saved. */
const NONE_SAVED: SavedProps = { setups: [], onUnsave: () => {} };

/** A set-up saved after the Stafford's 4...dxc6: 5.d3 Bc5 6.Be2 Qd4 7.O-O, where 7...Bg4? is punished by 8.Bxg4. */
const SAVED: SavedSetup = {
  line: [
    'e2e4',
    'e7e5',
    'g1f3',
    'g8f6',
    'f3e5',
    'b8c6',
    'e5c6',
    'd7c6',
    'd2d3',
    'f8c5',
    'f1e2',
  ].concat(['d8d4', 'e1g1']),
  source: DONE.source,
  reach: 0.12,
  trapped: 0.1,
  gain: 0.12,
  lines: [{ uci: 'c8g4', share: 0.1, cost: 0.17, answer: 'e2g4' }],
  measured: false,
};

/** Where `SETUP`'s run opens: the Stafford's 4...dxc6 5.d3. */
const RUN_LINE = SAVED.line.slice(0, 9);

/** A set-up from `RUN_LINE`: 5...Bc5 6.Be2 Qd4, entered by Black's 6...Qd4, threatening mate on f2. */
const SETUP: Setup = {
  line: ['f8c5', 'f1e2', 'd8d4'],
  mistakes: [{ uci: 'e1g1', share: 0.3, cost: 0.4 }],
  reach: 0.12,
  payoff: 0.036,
  trapped: 0.3,
  gain: 0.12,
  score: 0.0043,
  before: 0.55,
  entering: 0,
};

/** A run done from the board's position with `setups` found. */
const foundHere = (...setups: Setup[]): FinderProps => ({
  ...DONE,
  run: { running: false },
  found: {
    lesson: STAFFORD,
    setups: setups.map((setup) => estimatedSetup(RUN_LINE, setup, DONE.source)),
  },
});

/** The list with one set-up from elsewhere, `SETUP` with its gain at `gain`, as its last row. */
const foundAt = (gain: number): Partial<Props> => ({
  finder: { ...foundHere({ ...SETUP, gain }), from: 'elsewhere' },
});

/** `lesson` with no gain on any marked mistake, as a trap is before the importer measures it. */
const unmeasured = (lesson: Lesson): Lesson => ({
  ...lesson,
  positions: Object.fromEntries(
    Object.entries(lesson.positions).map(([key, entry]) => [
      key,
      {
        ...entry,
        moves: entry.moves.map(({ mistake, ...move }) =>
          mistake ? { ...move, mistake: { ...mistake, gain: undefined } } : move,
        ),
      },
    ]),
  ),
});

/** The finder's button, named by its tooltip. */
const FIND_TIP = 'Find set-ups from this position';
/** A saved row's bookmark, forgetting the set-up, named by its tooltip. */
const UNSAVE_TIP = 'Remove from saved';
/** A found row's bookmark, saving the set-up. */
const SAVE_TIP = 'Save';
const CONTROLS = [FIND_TIP, UNSAVE_TIP, SAVE_TIP, 'Guides: all'];

/** A list of `lesson`'s opportunities, the one the page names, then those of the guides `beside` it. */
const listing = (lesson: Lesson, ...beside: Lesson[]) => {
  const lessons = [lesson, ...beside].map((each) => ({ shipped: each, lesson: each, band: BAND }));
  return { lessons, home: lesson, filter: { lessons, onChange: () => {}, picking: false } };
};
/** `setups` saved in `lesson`. */
const savedIn = (lesson: Lesson, ...setups: SavedSetup[]): SavedProps => ({
  ...NONE_SAVED,
  setups: [{ lesson, setups }],
});

/** Mounts the Stafford lesson's list with `props` in the page; `update` renders it with others. */
function mount(props: Partial<Props>) {
  const host = document.createElement('div');
  // In the page, where React Native Web listens for presses and focus can go.
  document.body.append(host);
  const root = createRoot(host);
  const update = (next: Partial<Props>) =>
    act(() =>
      root.render(
        <SilkProvider theme={themes.dark}>
          <SettingsProvider>
            <OpportunityPanel
              {...listing(STAFFORD)}
              loading={[]}
              shown
              line={BOARD}
              progress={UNTOUCHED}
              players="Lichess players rated 1400–1599"
              onOpen={() => {}}
              onGuide={() => {}}
              onPreview={() => {}}
              onPreviewEnd={() => {}}
              saved={NONE_SAVED}
              finder={DONE}
              density="comfortable"
              {...next}
            />
          </SettingsProvider>
        </SilkProvider>,
      ),
    );
  update(props);
  const unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  return { host, update, unmount };
}

/** Renders the Stafford lesson's list with `props`, and reads its host with `read`. */
function render<T>(props: Partial<Props>, read: (host: HTMLElement) => T): T {
  const { host, unmount } = mount(props);
  const result = read(host);
  unmount();
  return result;
}

/** The list's rows in `host`, leaving out its buttons: the finder's and the bookmarks. */
const rowsIn = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>('[role="button"]')].filter(
    (row) => !CONTROLS.includes(row.getAttribute('aria-label')!),
  );

/** The position after `line`. */
const positionAfter = (line: readonly Uci[]) => lineKeys(line).at(-1)!;

/** The aria-labels of the list's rows in `host`. */
const labelsIn = (host: HTMLElement) => rowsIn(host).map((row) => row.getAttribute('aria-label'));

/** The bookmarks in `host` named `tip`. */
const bookmarksIn = (host: HTMLElement, tip: string) => [
  ...host.querySelectorAll<HTMLElement>(`[aria-label="${tip}"]`),
];

const labels = (props: Partial<Props> = {}) => render(props, labelsIn);

const text = (props: Partial<Props>) => render(props, (host) => host.textContent ?? '');

describe('OpportunityList', () => {
  // Every Stafford mark sits on a measured set-up; those whose set-up pays too little in the band list as mistakes, after.
  const ranked = lessonOpportunities(STAFFORD, BAND, BOARD).setups;
  /** The rows listed from the board after `line`, both parts. */
  const rowsAfter = (line: readonly Uci[]) => {
    const { setups, mistakes } = lessonOpportunities(STAFFORD, BAND, line);
    return setups.length + mistakes.length;
  };
  const listed = rowsAfter(BOARD);

  it('lists the ranked opportunities, each saying the moves before it and its meters aloud', () => {
    const said = labels();
    expect(said).toHaveLength(listed);
    expect(said[0]).toMatch(
      /^5\.\.\.Bc5, after 4\.\.\.dxc6 5\.Nc3, set up in 27% of games, trapped 26% of the time, knowing it gains 61%, punished with mate$/,
    );
  });

  it("names each meter's column in its tooltip, over rows only", () => {
    const columns = [
      'Set up: how often',
      'Trapped: once the trap is set up',
      'Gain: each time the opponent is trapped',
    ];
    const shown = text({});
    for (const column of columns) expect(shown).toContain(column);
    // Each takes keyboard focus, which opens its tip.
    const focusable = render({}, (host) =>
      [...host.querySelectorAll('[tabindex="0"]')].map((el) => el.textContent ?? ''),
    );
    for (const column of columns)
      expect(focusable.some((tip) => tip.startsWith(column))).toBe(true);
    // A lesson that marks no mistake, with nothing saved or found: no rows, so no columns.
    const antiLondon = readShippedLesson('anti-london');
    const empty = text({ ...listing(antiLondon) });
    for (const column of columns) expect(empty).not.toContain(column);
    // Its saved or found set-ups alone are rows too.
    const saved = savedIn(antiLondon, SAVED);
    expect(text({ ...listing(antiLondon), saved })).toContain(columns[0]);
    expect(text({ ...listing(antiLondon), finder: foundHere(SETUP) })).toContain(columns[0]);
  });

  it('shows and says what knowing a row gains or costs, a dash where not measured', () => {
    // The row's words up to its caption, so its last meter ends them.
    const worth = (props: Partial<Props>) =>
      render(props, (host) => rowsIn(host).at(-1)!.textContent?.split('after ')[0]);
    expect(worth(foundAt(0.17))).toMatch(/\+17%$/);
    expect(render(foundAt(0.17), labelsIn).at(-1)).toContain('knowing it gains 17%');
    // Under 10%, a tenth, as reach and share show it, so the three multiply as they rank.
    expect(worth(foundAt(0.053))).toMatch(/\+5\.3%$/);
    expect(render(foundAt(0.053), labelsIn).at(-1)).toContain('knowing it gains 5.3%');
    // A set-up measured on the device can cost more than it pays: a minus, never "+-".
    expect(worth(foundAt(-0.216))).toMatch(/\u221222%$/);
    expect(render(foundAt(-0.216), labelsIn).at(-1)).toContain('playing for it costs 22%');
    expect(worth(foundAt(-0.0004))).toMatch(/\+0\.0%$/);
    expect(worth(foundAt(-0.0006))).toMatch(/\u22120\.1%$/);
    // A punishment that mates is marked beside its move.
    const titles = render({}, (host) => rowsIn(host).map((row) => row.textContent ?? ''));
    expect(titles[0]).toMatch(/^5\.\.\.Bc5 #/);
    expect(titles[2]).not.toContain('#');
    expect(worth({ ...listing(unmeasured(readShippedLesson('london'))), line: [] })).toMatch(
      /\u2013$/,
    );
  });

  it('dims what the person played against never plays into, and nothing without one', () => {
    // Ned has only ever played 5.d3 there, so no other fifth move leads him to a trap.
    const toTrap = game('white', ...BC5);
    const lesson = personLesson(STAFFORD, [toTrap, toTrap]);
    const names = (props: Partial<Props>) =>
      render(props, (host) =>
        rowsIn(host).map((row) => {
          // A row starts with its name, a move's pieces nested in it.
          const name = row.querySelector<HTMLElement>('[dir="auto"]')!;
          const never = row.getAttribute('aria-label')!.includes('set up in 0% of games');
          return { never, color: getComputedStyle(name).color };
        }),
      );
    const his = names({ ...listing(lesson), person: NED });
    const colors = (rows: typeof his, never: boolean) =>
      new Set(rows.filter((row) => row.never === never).map(({ color }) => color));
    expect([colors(his, true).size, colors(his, false).size]).toEqual([1, 1]);
    expect(colors(his, true)).not.toEqual(colors(his, false));
    expect(new Set(names({}).map(({ color }) => color)).size).toBe(1);
  });

  it('keeps what a single game of theirs passed by in doubt', () => {
    const lesson = personLesson(STAFFORD, [game('white', ...BC5)]);
    const doubt = 'only game counted from there';
    const never = (props: Partial<Props>) =>
      labels(props).filter((label) => label!.includes('set up in 0% of games'));
    const once = never({ ...listing(lesson), person: NED });
    expect(once.length).toBeGreaterThan(0);
    for (const label of once) expect(label).toContain(doubt);
    const toTrap = game('white', ...BC5);
    const twice = never({ ...listing(personLesson(STAFFORD, [toTrap, toTrap])), person: NED });
    for (const label of twice) expect(label).not.toContain(doubt);
  });

  it("says the count of a move their only game played before the board's set-up", () => {
    const said = (...games: ReturnType<typeof game>[]) =>
      labels({
        ...listing(personLesson(SHIPPED, games)),
        line: uciLine(...BC5.slice(0, -1)),
        person: NED,
      }).find((label) => label!.includes('5...Bc5, '));
    const there = game('white', ...BC5);
    expect(said(there)).toContain(
      'after 5.d3, played in their one counted game, may not repeat it',
    );
    expect(said(there, there)).not.toContain('may not repeat it');
  });

  it('keeps in doubt a trap they got to once by another order of moves, and dims it', () => {
    // Ned answers 1.e4 e5 with 2.Nc3, and got to the trap only by 1.Nf3 e5 2.e4.
    const other = game('white', 'e4', 'e5', 'Nc3');
    const there = (reply: string) => game('white', 'Nf3', 'e5', 'e4', ...BC5.slice(3), reply);
    const row = (...games: ReturnType<typeof game>[]) =>
      render(
        {
          ...listing(personLesson(STAFFORD, [other, other, ...games])),
          line: uciLine('e4', 'e5'),
          person: NED,
        },
        (host) => {
          const found = rowsIn(host).find((each) =>
            each.getAttribute('aria-label')!.startsWith('5...Bc5, after 4...dxc6 5.d3'),
          )!;
          const name = found.querySelector<HTMLElement>('[dir="auto"]')!;
          return {
            said: found.getAttribute('aria-label')!,
            shown: found.textContent!,
            color: getComputedStyle(name).color,
          };
        },
      );
    const fell = 'in only one of the games counted';
    const passed = 'only game counted from there';
    const once = row(there('Bg5'));
    expect(once.said).toContain('set up in 0% of games');
    expect(once.said).toContain('may not repeat it');
    expect(once.shown).toContain(fell);
    expect(row(there('Bg5'), there('Bg5')).shown).not.toContain(fell);
    expect(row(there('Be2')).shown).toContain(passed);
    expect(row(there('Be2'), there('Be2')).shown).not.toContain(passed);
    // It is still a trap their games never go towards, unlike with no games of theirs.
    const [everyone] = render({ line: uciLine('e4', 'e5') }, (host) =>
      rowsIn(host).map(
        (each) => getComputedStyle(each.querySelector<HTMLElement>('[dir="auto"]')!).color,
      ),
    );
    expect(once.color).not.toBe(everyone);
  });

  it("names the person's games in its tip, or says why none counts from the board on", () => {
    expect(text({ person: NED })).toContain(
      'against Ned, by their own games and, where they have none, Lichess players rated 1400–1599',
    );
    expect(text({ person: { ...NED, speed: 'rapid' } })).toContain('by their own rapid games');
    const unmet = text({ person: NED, unmet: 'Ned plays 1...e5 in none of their 12 games.' });
    expect(unmet).toContain('Ned plays 1...e5');
    expect(unmet).not.toContain('by their own games');
  });

  it("still names the person's games on a board they never had, where they count further on", () => {
    // Ned gets to the same trap by 1.Nf3 e5 2.e4 Nf6, never through 1.e4 e5.
    const games = [game('white', 'Nf3', 'e5', 'e4', ...BC5.slice(3), 'Bg5')];
    const said = text({
      ...listing(personLesson(STAFFORD, games)),
      line: uciLine('e4', 'e5'),
      person: NED,
      unmet: 'Ned plays 1.e4 in none of their one game.',
    });
    expect(said).toContain('by their own games');
    expect(said).not.toContain('Ned plays 1.e4');
  });

  it("opens a row's opportunity, its line, when it is pressed", () => {
    const onOpen = jest.fn<OpenOpportunity>();
    render({ onOpen }, (host) => {
      act(() => rowsIn(host)[0].click());
    });
    // Without stored lines: up to the entering move, for the learner to play it.
    expect(onOpen).toHaveBeenCalledWith(ranked[0].line.slice(0, -1), {
      key: ranked[0].key,
      lesson: STAFFORD.id,
    });
  });

  it("opens a mistake's row at the position it leads to, and opens or forgets a save of its set-up", () => {
    const line = uciLine('e4', 'e5');
    const { setups, mistakes } = lessonOpportunities(STAFFORD, BAND, line);
    const [mistake] = mistakes;
    const onOpen = jest.fn<OpenOpportunity>();
    render({ line, onOpen }, (host) => act(() => rowsIn(host)[setups.length].click()));
    expect(onOpen).toHaveBeenCalledWith(mistake.line, { key: mistake.next, lesson: STAFFORD.id });
    const onUnsave = jest.fn();
    const save: SavedSetup = {
      ...SAVED,
      line: mistake.line.slice(0, -1),
      lines: [{ uci: mistake.move.uci, cost: 0.3 }],
    };
    const onGuide = jest.fn<Props['onGuide']>();
    render({ line, saved: { ...savedIn(STAFFORD, save), onUnsave }, onGuide }, (host) => {
      act(() => bookmarksIn(host, UNSAVE_TIP)[0].click());
      act(() => rowsIn(host)[setups.length].click());
    });
    expect(onUnsave).toHaveBeenCalledWith(mistake.key);
    expect(onGuide).toHaveBeenCalledWith({ key: mistake.key, lesson: STAFFORD.id, from: 'saved' });
  });

  it('previews a row while a mouse or focus is in the list, but not under a moving finger', () => {
    const onPreview = jest.fn<(setup: SetupPreview) => void>();
    const onPreviewEnd = jest.fn<() => void>();
    const [first] = ranked;
    const outside = document.body.appendChild(document.createElement('button'));
    render({ onPreview, onPreviewEnd }, (host) => {
      const [row] = rowsIn(host);
      pointer(row, 'pointermove', 'touch');
      expect(onPreview).not.toHaveBeenCalled();
      pointer(row, 'pointermove', 'mouse');
      // The mouse leaving the row for the page leaves the list too.
      pointer(row, 'pointerout', 'mouse');
      act(() => row.focus());
      act(() => outside.focus());
    });
    outside.remove();
    // The board shows the set-up, with its likeliest mistake and the guide's punishment.
    const [cue] = first.cues;
    const setup: SetupPreview = {
      kind: 'setup',
      at: first.key,
      mistake: cue.move.uci,
      reply: cue.reply,
      mates: cue.mates,
    };
    expect(onPreview.mock.calls).toEqual([[setup], [setup]]);
    expect(onPreviewEnd).toHaveBeenCalledTimes(2);
  });

  it('previews a held row until the finger lifts, and plays nothing', () => {
    jest.useFakeTimers();
    const onOpen = jest.fn<OpenOpportunity>();
    const onPreview = jest.fn<(setup: SetupPreview) => void>();
    const onPreviewEnd = jest.fn<() => void>();
    render({ onOpen, onPreview, onPreviewEnd }, (host) => {
      const [row] = rowsIn(host);
      press(row, 'mousedown');
      act(() => jest.advanceTimersByTime(1000));
      expect(onPreview).toHaveBeenCalledTimes(1);
      expect(onPreviewEnd).not.toHaveBeenCalled();
      press(row, 'mouseup');
    });
    jest.useRealTimers();
    expect(onPreviewEnd).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ends the preview of a row that leaves the list while pointed at', () => {
    const onPreviewEnd = jest.fn<() => void>();
    const [first] = ranked;
    const [cue] = first.cues;
    const previewed: SetupPreview = {
      kind: 'setup',
      at: first.key,
      mistake: cue.move.uci,
      reply: cue.reply,
      mates: cue.mates,
    };
    render({ previewed, onPreviewEnd }, () => expect(onPreviewEnd).not.toHaveBeenCalled());
    // The list unmounting takes the row with it.
    expect(onPreviewEnd).toHaveBeenCalledTimes(1);
  });

  it('keeps previewing a pointed finder row as its likeliest mistake changes', () => {
    const onPreview = jest.fn<(setup: SetupPreview) => void>();
    const onPreviewEnd = jest.fn<() => void>();
    const at = positionAfter([...RUN_LINE, ...SETUP.line]);
    const previewed: SetupPreview = { kind: 'setup', at, mistake: 'e1g1', mates: false };
    const { update, unmount } = mount({
      finder: foundHere(SETUP),
      previewed,
      onPreview,
      onPreviewEnd,
    });
    expect(onPreview).not.toHaveBeenCalled();
    // The search sharpens: another reply is now the likeliest mistake.
    const sharper = { ...SETUP, mistakes: [{ uci: 'e2f3', share: 0.4, cost: 0.4 }] };
    update({ finder: foundHere(sharper), previewed, onPreview, onPreviewEnd });
    expect(onPreview.mock.calls).toEqual([[{ ...previewed, mistake: 'e2f3' }]]);
    expect(onPreviewEnd).not.toHaveBeenCalled();
    unmount();
  });

  it('previews nothing as a finder row not pointed at sharpens', () => {
    const onPreview = jest.fn<(setup: SetupPreview) => void>();
    const { update, unmount } = mount({ finder: foundHere(SETUP), onPreview });
    const sharper = { ...SETUP, mistakes: [{ uci: 'e2f3', share: 0.4, cost: 0.4 }] };
    update({ finder: foundHere(sharper), onPreview });
    expect(onPreview).not.toHaveBeenCalled();
    unmount();
  });

  it("previews a set-up's likeliest mistake, and a saved one's punishment", () => {
    const onPreview = jest.fn<(setup: SetupPreview) => void>();
    const saved = savedIn(STAFFORD, SAVED);
    render({ finder: foundHere(SETUP), saved, onPreview }, (host) => {
      for (const row of rowsIn(host).slice(-2)) pointer(row, 'pointermove', 'mouse');
    });
    const [kept, setup] = onPreview.mock.calls.map(([shown]) => shown);
    expect(kept).toEqual({
      kind: 'setup',
      at: positionAfter(SAVED.line),
      mistake: 'c8g4',
      reply: 'e2g4',
      mates: false,
    });
    expect(setup).toEqual({
      kind: 'setup',
      at: positionAfter([...RUN_LINE, ...SETUP.line]),
      mistake: 'e1g1',
      mates: false,
    });
  });

  it('previews and names no mistake of a saved set-up whose measure found none', () => {
    const onPreview = jest.fn<(setup: SetupPreview) => void>();
    const none: SavedSetup = { ...SAVED, trapped: 0, gain: 0, lines: [], measured: true };
    const label = render({ saved: savedIn(STAFFORD, none), onPreview }, (host) => {
      const row = rowsIn(host).at(-1)!;
      pointer(row, 'pointermove', 'mouse');
      return row.getAttribute('aria-label');
    });
    expect(label).not.toContain('mistake');
    expect(onPreview.mock.lastCall![0]).toEqual({
      kind: 'setup',
      at: positionAfter(SAVED.line),
      mates: false,
    });
  });

  it('marks a set-up row seen once its set-up was shown', () => {
    const progress = { seen: [positionHash(ranked[0].key)], passed: [] };
    expect(labels({ progress })[0]).toMatch(/, seen$/);
  });

  it("lists the set-ups after the lesson's, opens one's guide, and saves one from its bookmark", () => {
    const onGuide = jest.fn<Props['onGuide']>();
    const onSave = jest.fn<NonNullable<FinderProps['onSave']>>();
    const said = render({ finder: { ...foundHere(SETUP), onSave }, onGuide }, (host) => {
      const rows = rowsIn(host);
      act(() => rows.at(-1)!.click());
      act(() => bookmarksIn(host, SAVE_TIP)[0].click());
      return { labels: rows.map((row) => row.getAttribute('aria-label')) };
    });
    expect(said.labels).toHaveLength(listed + 1);
    expect(said.labels.at(-1)).toMatch(
      /^6\.\.\.Qd4, likeliest mistake 7\.O-O.*set up in 12% of games, trapped 30% of the time, knowing it gains 12%$/,
    );
    const key = lastStep([...RUN_LINE, ...SETUP.line]).key;
    expect(onGuide).toHaveBeenCalledWith({ key: key, lesson: STAFFORD.id, from: 'found' });
    expect(onSave).toHaveBeenCalledWith(estimatedSetup(RUN_LINE, SETUP, DONE.source));
  });

  it('lists a saved set-up the lesson lists too in its own part once the board is past it, to forget it there (#273)', () => {
    const [first] = ranked;
    const [cue] = first.cues;
    const again: SavedSetup = {
      ...SAVED,
      line: first.line,
      lines: [{ uci: cue.move.uci, share: 0.2, cost: 0.3, answer: cue.reply }],
    };
    const onUnsave = jest.fn();
    const saved = { ...savedIn(STAFFORD, again), onUnsave };
    const past = { line: [...first.line, cue.move.uci] };
    const shown = render({ ...past, saved }, (host) => {
      act(() => bookmarksIn(host, UNSAVE_TIP)[0].click());
      return { text: host.textContent ?? '', labels: labelsIn(host) };
    });
    expect(shown.labels).toHaveLength(rowsAfter(past.line) + 1);
    expect(shown.text).toContain('Saved');
    expect(onUnsave).toHaveBeenCalledWith(first.key);
    // A saved one is listed off the guide too.
    expect(text({ line: uciLine('d4'), saved })).toContain('Set up: how often');
  });

  it('runs the finder from a position it has not run from, and is disabled where it runs', () => {
    const onFind = jest.fn();
    const button = (from: FinderProps['from']) =>
      render({ finder: { ...DONE, from, onFind } }, (host) => {
        const found = host.querySelector<HTMLElement>(`[aria-label="${FIND_TIP}"]`)!;
        act(() => found.click());
        return found;
      });
    button('none');
    button('elsewhere');
    expect(onFind).toHaveBeenCalledTimes(2);
    button('here');
    expect(onFind).toHaveBeenCalledTimes(2);
  });

  it('says what the finder is doing: searching, done with nothing, or found elsewhere', () => {
    const searching = text({ finder: { ...DONE, run: { ...DONE.run, running: true } } });
    expect(searching).toContain('the likeliest set-ups show within seconds');
    expect(searching).not.toContain('No opportunity found');
    expect(text({})).toContain('No opportunity found from here.');
    const elsewhere = render(foundAt(SETUP.gain), (host) => ({
      text: host.textContent ?? '',
      labels: labelsIn(host),
    }));
    expect(elsewhere.text).toContain('From another position');
    expect(elsewhere.labels.at(-1)).toMatch(/^6\.\.\.Qd4/);
    expect(text({ finder: foundHere(SETUP) })).not.toContain('No opportunity found');
  });

  it("names the replies' source on its chip: Maia's estimate, or lichess's counted games", () => {
    const shown = text({});
    expect(shown).toContain('Maia 1500');
    expect(shown).toContain('Sign in with lichess to count real games');
    const counted = text({ finder: { ...DONE, source: { from: 'lichess', band: 1400 } } });
    expect(counted).toContain('lichess 1400–1599');
    expect(counted).toContain('Counted: how often lichess players rated 1400–1599');
    expect(counted).toContain('Where too few games reach a position, Maia 1500 estimates them.');
  });

  it('says when the search stopped short, and retries it from the button', () => {
    const retry = jest.fn();
    const finder = { ...DONE, run: { ...DONE.run, retry } };
    const said = render({ finder }, (host) => {
      act(() => host.querySelector<HTMLElement>(`[aria-label="Try again"]`)!.click());
      return host.textContent ?? '';
    });
    expect(said).toContain(STOPPED_SHORT);
    expect(said).not.toContain('No opportunity found');
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('searches deeper from the button once the search stops at its budget', () => {
    const more = jest.fn();
    const finder = { ...DONE, run: { ...DONE.run, more } };
    const said = render({ finder }, (host) => {
      act(() => host.querySelector<HTMLElement>(`[aria-label^="Search deeper"]`)!.click());
      return host.textContent ?? '';
    });
    expect(said).toContain('No opportunity found nearby.');
    expect(more).toHaveBeenCalledTimes(1);
  });

  it("lists the saved set-ups under their source after the lesson's, then the found ones", () => {
    const onUnsave = jest.fn();
    const kept: SavedSetup = { ...SAVED, source: { from: 'lichess', band: 1400 } };
    const saved = { ...savedIn(STAFFORD, kept), onUnsave };
    const shown = render({ finder: foundHere(SETUP), saved }, (host) => {
      act(() => bookmarksIn(host, UNSAVE_TIP)[0].click());
      return { text: host.textContent ?? '', labels: labelsIn(host) };
    });
    expect(onUnsave).toHaveBeenCalledWith(positionAfter(SAVED.line));
    expect(shown.text).toMatch(/Saved.*lichess 1400–1599.*From this position.*Maia 1500/);
    // The saved set-up, then the found one.
    expect(shown.labels).toHaveLength(listed + 2);
    expect(shown.labels.at(-2)).toMatch(/^7\.O-O, likeliest mistake 7…Bg4/);
    expect(shown.labels.at(-1)).toMatch(/^6\.\.\.Qd4/);
    const byNed = { ...SAVED, source: { ...NED, speed: 'rapid' as const } };
    expect(text({ saved: savedIn(STAFFORD, byNed) })).toContain('Ned · rapid');
  });

  it("doesn't call a run empty that found only set-ups listed above", () => {
    const setups = [estimatedSetup(RUN_LINE, SETUP, DONE.source)];
    const said = text({ finder: foundHere(SETUP), saved: savedIn(STAFFORD, ...setups) });
    expect(said).toMatch(/Saved.*From this position/);
    expect(said).not.toContain('No opportunity found');
  });

  it('offers no save where there is no lesson to save a set-up under', () => {
    const finder = { ...foundHere(SETUP), onSave: undefined };
    expect(render({ finder }, (host) => bookmarksIn(host, SAVE_TIP))).toHaveLength(0);
  });

  it('lets the lesson list a found set-up it lists too, save it from its row, and open its guide', () => {
    const [first] = ranked;
    const [cue] = first.cues;
    const found: SavedSetup = {
      ...SAVED,
      line: first.line,
      lines: [{ uci: cue.move.uci, share: 0.2, cost: 0.3 }],
    };
    const onSave = jest.fn<NonNullable<FinderProps['onSave']>>();
    const onGuide = jest.fn<Props['onGuide']>();
    const labels = render(
      { finder: { ...DONE, found: { lesson: STAFFORD, setups: [found] }, onSave }, onGuide },
      (host) => {
        act(() => bookmarksIn(host, SAVE_TIP)[0].click());
        act(() => rowsIn(host)[0].click());
        return labelsIn(host);
      },
    );
    expect(labels).toHaveLength(listed);
    expect(onSave).toHaveBeenCalledWith(found);
    expect(onGuide).toHaveBeenCalledWith({ key: first.key, lesson: STAFFORD.id, from: 'found' });
    // Saved too, its row forgets it and offers no second save.
    const saved = savedIn(STAFFORD, found);
    const tips = render(
      { finder: { ...DONE, found: { lesson: STAFFORD, setups: [found] } }, saved },
      (host) => [bookmarksIn(host, UNSAVE_TIP).length, bookmarksIn(host, SAVE_TIP).length],
    );
    expect(tips).toEqual([1, 0]);
  });

  it('lets the lesson list a saved set-up it lists too, forget it from its row, and open its guide', () => {
    const [first] = ranked;
    const [cue] = first.cues;
    const again: SavedSetup = {
      ...SAVED,
      line: first.line,
      lines: [{ uci: cue.move.uci, cost: 0.3, answer: cue.reply }],
    };
    const onUnsave = jest.fn();
    const onGuide = jest.fn<Props['onGuide']>();
    const saved = { ...savedIn(STAFFORD, again), onUnsave };
    const shown = render({ saved, onGuide }, (host) => {
      act(() => bookmarksIn(host, UNSAVE_TIP)[0].click());
      act(() => rowsIn(host)[0].click());
      return { text: host.textContent ?? '', labels: labelsIn(host) };
    });
    expect(shown.labels).toHaveLength(listed);
    expect(shown.text).not.toContain('Saved');
    expect(onUnsave).toHaveBeenCalledWith(first.key);
    // The lesson stores no lines for it: the row opens the saved one's guide.
    expect(onGuide).toHaveBeenCalledWith({ key: first.key, lesson: STAFFORD.id, from: 'saved' });
  });
});

describe('of several guides', () => {
  const [ITALIAN, EVANS] = ['italian', 'evans-gambit'].map((id) => readShippedLesson(id));
  // The Italian's, which the page names, and the Evans Gambit has it too.
  const line = uciLine('e4', 'e5', 'Bc4', 'Nc6', 'Nf3');
  const IN_EVANS = `, in ${EVANS.title}`;

  it('names the guide of a row not of the one the page names, and opens it there', () => {
    const onGuide = jest.fn<Props['onGuide']>();
    const { said, text } = render({ ...listing(ITALIAN, EVANS), line, onGuide }, (host) => {
      const rows = rowsIn(host);
      const said = rows.map((row) => row.getAttribute('aria-label')!);
      const evans = rows[said.findIndex((label) => label.endsWith(IN_EVANS))];
      act(() => evans.click());
      return { said, text: evans.textContent };
    });
    expect(text).toContain(EVANS.title);
    expect(onGuide).toHaveBeenCalledWith({
      key: expect.any(String),
      lesson: EVANS.id,
      from: undefined,
    });
    // The page's own say nothing more.
    expect(said.some((label) => !label.includes(', in '))).toBe(true);
    expect(said.join()).not.toContain(`in ${ITALIAN.title}`);
  });

  it('chooses which guides it lists, the one the page names first, with how many traps each has', () => {
    const both = listing(EVANS, ITALIAN);
    const onChange = jest.fn<Props['filter']['onChange']>();
    const choices = (props: Partial<Props>, pick: string) => {
      const { host, unmount } = mount({ ...both, line, ...props });
      const button = host.querySelector<HTMLElement>('[aria-label^="Guides: "]')!;
      act(() => button.click());
      const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
      const said = options.map((option) => option.getAttribute('aria-label')!);
      act(() => options[said.findIndex((label) => label.startsWith(pick))].click());
      unmount();
      return [button.getAttribute('aria-label'), ...said];
    };
    const filter = { ...both.filter, onChange };
    const count = (lesson: Lesson, ...beside: Lesson[]) => {
      const { setups, mistakes } = allOpportunities(listing(lesson, ...beside).lessons, line);
      return setups.length + mistakes.length;
    };
    const said = choices({ filter }, ITALIAN.title);
    expect(said).toEqual([
      'Guides: all',
      `All guides, ${count(EVANS, ITALIAN)} traps`,
      `${EVANS.title}, ${count(EVANS)} traps`,
      `${ITALIAN.title}, ${count(ITALIAN)} traps`,
    ]);
    expect(onChange).toHaveBeenLastCalledWith({ id: ITALIAN.id });
    // The page's own is whichever it names from then on.
    choices({ filter }, EVANS.title);
    expect(onChange).toHaveBeenLastCalledWith('home');
    const [only] = choices({ filter, lessons: both.lessons.slice(0, 1) }, 'All guides');
    expect(only).toBe(`Guides: ${EVANS.title}`);
    expect(onChange).toHaveBeenLastCalledWith('all');
    // One with nothing here but a save can be chosen too.
    const bare = { ...ITALIAN, positions: {} };
    const { lessons } = listing(EVANS, bare);
    const saving = { lessons, filter: { ...filter, lessons }, saved: savedIn(bare, SAVED) };
    expect(choices(saving, ITALIAN.title)).toContain(`${ITALIAN.title}, 1 trap`);
    expect(onChange).toHaveBeenLastCalledWith({ id: ITALIAN.id });
  });

  it("doesn't name on its rows the only guide it is filtered to", () => {
    const both = listing(ITALIAN, EVANS);
    const said = labels({ ...both, line, lessons: both.lessons.slice(1) });
    expect(said.length).toBeGreaterThan(0);
    expect(said.filter((label) => label!.endsWith(IN_EVANS))).toEqual([]);
  });

  it('offers no choice where one guide has the position', () => {
    const disabled = render({ ...listing(ITALIAN), line }, (host) =>
      host.querySelector('[aria-label^="Guides: "]')!.getAttribute('aria-disabled'),
    );
    expect(disabled).toBe('true');
  });

  it("doesn't name it again on a row set in under one of the same guide", () => {
    const both = listing(ITALIAN, EVANS);
    const inEvans = ({ guide }: OpportunityRow) => guide.id === EVANS.id;
    const { lessons } = both;
    const rows = lessonRows({ lessons, guides: lessons, line, progress: UNTOUCHED });
    expect(rows.some((row) => inEvans(row) && row.nested.some(inEvans))).toBe(true);
    const named = rows.flatMap((row) => [
      ...(inEvans(row) ? [row] : []),
      ...(inEvans(row) ? [] : row.nested.filter(inEvans)),
    ]);
    const said = labels({ ...both, line }).filter((label) => label!.endsWith(IN_EVANS));
    expect(said).toHaveLength(named.length);
  });

  it('loads the guides that are missing, once it shows', () => {
    const { update, unmount } = mount({ loading: ['evans-gambit'], shown: false });
    expect(mockAsked).toEqual([]);
    update({ loading: ['evans-gambit'] });
    expect(mockAsked).toEqual(['evans-gambit']);
    unmount();
  });
});

describe('a set-up with stored lines (plan, piece 6)', () => {
  /** The Stafford as shipped, its set-ups storing their lines. */
  const GUIDED = SHIPPED;
  const key = positionAfter(uciLine(...BC5));
  const guide = opportunityGuide(GUIDED, key, BAND)!;
  /** Where in the list's `labels` 5...Bc5's row stands, and where the rows set in under it end: at the count of the rest. */
  const rowIn = (labels: readonly string[]) => {
    const at = labels.findIndex((label) =>
      label.startsWith(`${guide.name}, 5...Bc5, likeliest mistake 6.Bg5`),
    );
    const further = labels.findIndex((label, i) => i > at && label.endsWith('further down'));
    return { at, further };
  };

  it('reads as cause and effect, and opens in place with the game where it is', () => {
    const onGuide = jest.fn<Props['onGuide']>();
    const row = render({ ...listing(GUIDED), onGuide }, (host) => {
      const found = rowsIn(host).find((each) => each.textContent?.includes('after 5.d3'))!;
      act(() => found.click());
      return found.textContent;
    });
    // Its name first (plan, piece 8), then its line.
    expect(row).toMatch(/after 5\.d3 \d+%: 5…Bc5 · 6\.Bg5\? \d+% Nxe4! # \+1/);
    expect(row?.startsWith(guide.name!)).toBe(true);
    expect(onGuide).toHaveBeenCalledWith({ key: key, lesson: GUIDED.id });
  });

  it("shows the opened set-up's guide in the list's place: get there, then every reply", () => {
    const onJump = jest.fn<OpenedGuide['onJump']>();
    const onBack = jest.fn();
    const opened: OpenedGuide = {
      shown: 'all',
      guide: opportunityGuide(GUIDED, key, BAND)!,
      meters: {},
      place: guidePlace(opportunityGuide(GUIDED, key, BAND)!, [key]),
      marks: new Map(),
      familyOf: () => undefined,
      onJump,
      onPreview: () => {},
      onPreviewEnd: () => {},
      onBack,
    };
    const shown = render({ ...listing(GUIDED), opened }, (host) => {
      const text = host.textContent ?? '';
      const rows = [...host.querySelectorAll<HTMLElement>('[role="button"]')];
      act(() => rows.find((row) => row.getAttribute('aria-label')?.startsWith('6.Bg5'))!.click());
      act(() => host.querySelector<HTMLElement>('[aria-label="Close the guide"]')!.click());
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      return text;
    });
    // Its name and idea (plan, piece 8) above the tree.
    expect(shown).toContain(guide.name!);
    expect(shown).toContain(guide.idea!.text);
    expect(shown).toContain('Get there');
    expect(shown).toContain("White's replies");
    expect(shown).toContain('best');
    expect(shown).not.toContain('Opportunities');
    expect(onJump).toHaveBeenCalledWith(uciLine(...BC5, 'Bg5', 'Nxe4').slice(BC5.length));
    // The back button, then Escape.
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('draws another guide opened from one, a navigation in a transition, before asking for its families', () => {
    const other = opportunityGuide(GUIDED, keyAfter(...START, 'e5', 'Ne4'), BAND)!;
    const { host, update, unmount } = mount({ ...listing(GUIDED) });
    /** Opens `shown`: whether its row `label` is drawn by the time a family is asked for. */
    const drawsFirst = (shown: typeof guide, label: string) => {
      let drawn: boolean | undefined;
      const opened: OpenedGuide = {
        shown: 'all',
        guide: shown,
        meters: {},
        place: guidePlace(shown, [shown.key]),
        marks: new Map(),
        familyOf: (reply) => {
          drawn ??= !!host.querySelector(`[aria-label^="${label}"]`);
          return rowFamily(GUIDED, BAND, shown, reply);
        },
        onJump: () => {},
        onPreview: () => {},
        onPreviewEnd: () => {},
        onBack: () => {},
      };
      act(() => startTransition(() => update({ ...listing(GUIDED), opened })));
      expect(host.querySelector('[aria-label^="Same trap on"]')).not.toBeNull();
      return drawn;
    };
    expect(drawsFirst(guide, '6.Nc3')).toBe(true);
    expect(drawsFirst(other, '6.d3')).toBe(true);
    expect(drawsFirst(guide, '6.Nc3')).toBe(true);
    unmount();
  });

  it('lets the row that guides a saved set-up list it, and forget it', () => {
    const { reply } = opportunityGuide(GUIDED, key, BAND)!.cause!;
    const again: SavedSetup = {
      ...SAVED,
      line: uciLine(...BC5),
      lines: [{ uci: reply.move.uci, cost: 0.3, answer: reply.answer!.uci }],
    };
    const onUnsave = jest.fn();
    const saved = { ...savedIn(STAFFORD, again), onUnsave };
    const shown = render({ ...listing(GUIDED), saved }, (host) => {
      act(() => bookmarksIn(host, UNSAVE_TIP)[0].click());
      return host.textContent ?? '';
    });
    expect(shown).not.toContain('Saved');
    expect(onUnsave).toHaveBeenCalledWith(key);
  });

  it('sets the listed set-ups further down its guide under its row, and counts the rest, which open its guide', () => {
    const onGuide = jest.fn<Props['onGuide']>();
    const labels = render({ ...listing(GUIDED), onGuide }, (host) => {
      const buttons = [...host.querySelectorAll<HTMLElement>('[role="button"]')];
      const named = buttons.map((each) => each.getAttribute('aria-label') ?? '');
      act(() => buttons[rowIn(named).further].click());
      return named;
    });
    const { at, further } = rowIn(labels);
    // Between them, 6.Bg5 Nxe4 among the rows set in under it, after its name.
    const nxe4 = opportunityGuide(GUIDED, keyAfter(...BC5, 'Bg5', 'Nxe4'), BAND)!;
    const prefix = `${nxe4.name}, 6...Nxe4, `;
    expect(labels.slice(at + 1, further).map((label) => label.slice(0, prefix.length))).toContain(
      prefix,
    );
    expect(onGuide).toHaveBeenCalledWith({ key: key, lesson: GUIDED.id });
  });

  it("sets in, under its row, the listed set-ups its guide reaches through those set-ups' own lines", () => {
    const listed = new Map(
      lessonOpportunities(GUIDED, BAND, BOARD).setups.map((row) => [row.key, row]),
    );
    // 9.Bxg4 hxg4, which 5...Bc5's guide reaches only through 8.h3 Qd6's own lines.
    const hxg4 = positionAfter(
      uciLine(...BC5, 'Be2', 'Ng4', 'O-O', 'h5', 'h3', 'Qd6', 'Bxg4', 'hxg4'),
    );
    const reached = opportunityGuide(GUIDED, key, BAND)!.nested.filter((next) => listed.has(next));
    expect(reached).toContain(hxg4);
    const labels = render({ ...listing(GUIDED) }, (host) =>
      [...host.querySelectorAll<HTMLElement>('[role="button"]')].map(
        (each) => each.getAttribute('aria-label') ?? '',
      ),
    );
    const { at, further } = rowIn(labels);
    const setIn = labels.slice(at + 1, further);
    // Each listed set-up its guide reaches is there once, set in under it or under a higher row that reaches it too.
    const labelOf = (key: string) => {
      const { san, line } = listed.get(key)!;
      const { name } = opportunityGuide(GUIDED, key, BAND)!;
      return `${name}, ${numberedMove(san, line.length)}, `;
    };
    const starting = reached.map(labelOf);
    for (const start of starting)
      expect(labels.slice(0, further).filter((label) => label.startsWith(start))).toHaveLength(1);
    for (const label of setIn) expect(starting.some((start) => label.startsWith(start))).toBe(true);
    expect(setIn.some((label) => label.startsWith(labelOf(hxg4)))).toBe(true);
  });
});

describe('OpportunityPlaceholder', () => {
  it("keeps the list's heading over a card saying why it is empty", () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() =>
      root.render(
        <SilkProvider theme={themes.dark}>
          <OpportunityPlaceholder />
        </SilkProvider>,
      ),
    );
    expect(host.textContent).toMatch(/^Opportunities.*Practice hides them/);
    act(() => root.unmount());
  });
});
