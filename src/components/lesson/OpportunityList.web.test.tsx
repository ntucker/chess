// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { lastStep, numberedMove } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { lineKeys } from '@/lesson/select';
import type { SetupPreview } from '@/lesson/view';
import { readShippedLesson, uciLine } from '@/lesson/lesson.fixture';
import { lessonOpportunities } from '@/lesson/opportunities';
import { guideRowPreview, opportunityGuide } from '@/lesson/opportunityGuide';
import { BC5, withoutStoredLines } from '@/lesson/opportunityGuide.fixture';
import { estimatedSetup, type SavedSetup } from '@/opportunity/saved';
import type { Setup } from '@/opportunity/setups';
import { positionHash, UNTOUCHED } from '@/progress/progress';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { STOPPED_SHORT } from './OpportunityGuide';
import type { FinderProps, OpenOpportunity, SavedProps } from './OpportunityList';
import { type OpenedOpportunity, OpportunityPanel } from './OpportunityPanel';

// Its font needs Expo's asset registry too.
jest.mock('@expo/vector-icons/Ionicons', () => () => null);
// An opened guide closes with Escape while the screen is in front.
jest.mock('expo-router', () => ({ useIsFocused: () => true }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SHIPPED = readShippedLesson('stafford');
/** The Stafford as a lesson imported before set-ups stored their lines: rows without guides. */
const STAFFORD = withoutStoredLines(SHIPPED);
/** The 1400 band, which the finder's limits were tuned at. */
const BAND = 2;
/** The board at the lesson's start: every row ahead. */
const START: readonly Uci[] = [];

type Props = Parameters<typeof OpportunityPanel>[0];

/** A set-up estimate run from the board's position and done, with nothing found. */
const DONE: FinderProps = {
  run: { running: false },
  found: [],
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
  found: setups.map((setup) => estimatedSetup(RUN_LINE, setup, DONE.source)),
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
const CONTROLS = [FIND_TIP, UNSAVE_TIP, SAVE_TIP];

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
              lesson={STAFFORD}
              band={BAND}
              line={START}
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

/** A pointer of `pointerType` moving on `row`, or leaving it for the page. */
const pointer = (row: HTMLElement, type: 'pointermove' | 'pointerout', pointerType: string) =>
  act(() => {
    // jsdom has no PointerEvent: a mouse event that carries the pointer's type.
    const event = new MouseEvent(type, {
      bubbles: true,
      relatedTarget: type === 'pointerout' ? document.body : null,
    });
    row.dispatchEvent(Object.assign(event, { pointerType }));
  });

/** A press going down on `row`, or lifting from it. */
const press = (row: HTMLElement, type: 'mousedown' | 'mouseup') =>
  act(() => {
    row.dispatchEvent(
      new MouseEvent(type, { bubbles: true, button: 0, buttons: type === 'mousedown' ? 1 : 0 }),
    );
  });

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
  const ranked = lessonOpportunities(STAFFORD, BAND, []).setups;
  /** The rows listed from the board after `line`, both parts. */
  const rowsAfter = (line: readonly Uci[]) => {
    const { setups, mistakes } = lessonOpportunities(STAFFORD, BAND, line);
    return setups.length + mistakes.length;
  };
  const listed = rowsAfter([]);

  it('lists the ranked opportunities, each saying the moves before it and its meters aloud', () => {
    const said = labels();
    expect(said).toHaveLength(listed);
    expect(said[0]).toMatch(
      /^5\.\.\.Bc5, after 4\.\.\.dxc6 5\.d3, set up in 3\.9% of games, trapped 24% of the time, knowing it gains 62%, punished with mate$/,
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
    const empty = text({ lesson: antiLondon });
    for (const column of columns) expect(empty).not.toContain(column);
    // Its saved or found set-ups alone are rows too.
    const saved = { ...NONE_SAVED, setups: [SAVED] };
    expect(text({ lesson: antiLondon, saved })).toContain(columns[0]);
    expect(text({ lesson: antiLondon, finder: foundHere(SETUP) })).toContain(columns[0]);
  });

  it('shows and says what knowing a row gains, a dash where not measured', () => {
    const worth = (props: Partial<Props>) =>
      render(props, (host) => rowsIn(host).at(-1)!.textContent);
    expect(worth(foundAt(0.17))).toMatch(/\+17%$/);
    expect(render(foundAt(0.17), labelsIn).at(-1)).toContain('knowing it gains 17%');
    // Under 10%, a tenth, as reach and share show it, so the three multiply as they rank.
    expect(worth(foundAt(0.053))).toMatch(/\+5\.3%$/);
    expect(render(foundAt(0.053), labelsIn).at(-1)).toContain('knowing it gains 5.3%');
    // A set-up measured on the device can cost more than it pays: a minus, never "+-".
    expect(worth(foundAt(-0.216))).toMatch(/\u221222%$/);
    expect(render(foundAt(-0.216), labelsIn).at(-1)).toContain('playing for it costs 22%');
    // A punishment that mates is marked beside its move.
    const titles = render({}, (host) => rowsIn(host).map((row) => row.textContent ?? ''));
    expect(titles[0]).toMatch(/^5\.\.\.Bc5 #/);
    expect(titles[2]).not.toContain('#');
    expect(worth({ lesson: unmeasured(readShippedLesson('london')) })).toMatch(/\u2013$/);
  });

  it("opens a row's opportunity, its line, when it is pressed", () => {
    const onOpen = jest.fn<OpenOpportunity>();
    render({ onOpen }, (host) => {
      act(() => host.querySelector<HTMLElement>('[role="button"]')!.click());
    });
    // Without stored lines: up to the entering move, for the learner to play it.
    expect(onOpen).toHaveBeenCalledWith(ranked[0].line.slice(0, -1), ranked[0].key);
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
    const saved = { ...NONE_SAVED, setups: [SAVED] };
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

  it('marks a set-up row seen once its set-up was shown', () => {
    const progress = { seen: [positionHash(ranked[0].key)], passed: [] };
    expect(labels({ progress })[0]).toMatch(/, seen$/);
  });

  it("lists the set-ups after the lesson's, opens one's guide, and saves one from its bookmark", () => {
    const onGuide = jest.fn<Props['onGuide']>();
    const onSave = jest.fn<FinderProps['onSave']>();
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
    expect(onGuide).toHaveBeenCalledWith(key);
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
    const saved = { ...NONE_SAVED, setups: [again], onUnsave };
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
    const saved = { ...NONE_SAVED, setups: [kept], onUnsave };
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
  });

  it("doesn't call a run empty that found only set-ups listed above", () => {
    const setups = [estimatedSetup(RUN_LINE, SETUP, DONE.source)];
    const said = text({ finder: foundHere(SETUP), saved: { ...NONE_SAVED, setups } });
    expect(said).toMatch(/Saved.*From this position/);
    expect(said).not.toContain('No opportunity found');
  });

  it('lets the lesson list a found set-up it lists too, save it from its row, and open its guide', () => {
    const [first] = ranked;
    const [cue] = first.cues;
    const found: SavedSetup = {
      ...SAVED,
      line: first.line,
      lines: [{ uci: cue.move.uci, share: 0.2, cost: 0.3 }],
    };
    const onSave = jest.fn<FinderProps['onSave']>();
    const onGuide = jest.fn<Props['onGuide']>();
    const labels = render({ finder: { ...DONE, found: [found], onSave }, onGuide }, (host) => {
      act(() => bookmarksIn(host, SAVE_TIP)[0].click());
      act(() => rowsIn(host)[0].click());
      return labelsIn(host);
    });
    expect(labels).toHaveLength(listed);
    expect(onSave).toHaveBeenCalledWith(found);
    expect(onGuide).toHaveBeenCalledWith(first.key);
    // Saved too, its row forgets it and offers no second save.
    const saved = { ...NONE_SAVED, setups: [found] };
    const tips = render({ finder: { ...DONE, found: [found] }, saved }, (host) => [
      bookmarksIn(host, UNSAVE_TIP).length,
      bookmarksIn(host, SAVE_TIP).length,
    ]);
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
    const saved = { ...NONE_SAVED, setups: [again], onUnsave };
    const shown = render({ saved, onGuide }, (host) => {
      act(() => bookmarksIn(host, UNSAVE_TIP)[0].click());
      act(() => rowsIn(host)[0].click());
      return { text: host.textContent ?? '', labels: labelsIn(host) };
    });
    expect(shown.labels).toHaveLength(listed);
    expect(shown.text).not.toContain('Saved');
    expect(onUnsave).toHaveBeenCalledWith(first.key);
    // The lesson stores no lines for it: the row opens the saved one's guide.
    expect(onGuide).toHaveBeenCalledWith(first.key);
  });
});

describe('a set-up with stored lines (plan, piece 6)', () => {
  /** The Stafford as shipped, its set-ups storing their lines. */
  const GUIDED = SHIPPED;
  const key = positionAfter(uciLine(...BC5));
  const guide = opportunityGuide(GUIDED, key, BAND)!;
  /** The guide opened, at its set-up. */
  const openedAt = (
    onJump: OpenedOpportunity['onJump'] = () => {},
    onBack = () => {},
    pointing: Partial<OpenedOpportunity> = {},
  ): OpenedOpportunity => ({
    guide,
    meters: {},
    here: key,
    onJump,
    onPreview: () => {},
    onPreviewEnd: () => {},
    onBack,
    ...pointing,
  });
  /** The guide's row whose label starts with `label`. */
  const guideRow = (host: HTMLElement, label: string) =>
    [...host.querySelectorAll<HTMLElement>('[role="button"]')].find((row) =>
      row.getAttribute('aria-label')?.startsWith(label),
    )!;

  it('reads as cause and effect, and opens in place with the game where it is', () => {
    const onGuide = jest.fn<Props['onGuide']>();
    const row = render({ lesson: GUIDED, onGuide }, (host) => {
      const found = rowsIn(host).find((each) => each.textContent?.startsWith('5...Bc5'))!;
      act(() => found.click());
      return found.textContent;
    });
    expect(row).toMatch(/after 5\.d3 \d+%: 5…Bc5 · 6\.Bg5\? \d+% Nxe4! # \+1/);
    expect(onGuide).toHaveBeenCalledWith(key);
  });

  it("shows the opened set-up's guide in the list's place: get there, then every reply", () => {
    const onJump = jest.fn<OpenedOpportunity['onJump']>();
    const onBack = jest.fn();
    const opened = openedAt(onJump, onBack);
    const shown = render({ lesson: GUIDED, opened }, (host) => {
      const text = host.textContent ?? '';
      const rows = [...host.querySelectorAll<HTMLElement>('[role="button"]')];
      act(() => rows.find((row) => row.getAttribute('aria-label')?.startsWith('6.Bg5'))!.click());
      act(() => host.querySelector<HTMLElement>('[aria-label="Close the guide"]')!.click());
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      return text;
    });
    expect(shown).toContain('Get there');
    expect(shown).toContain("White's replies");
    expect(shown).toContain('best');
    expect(shown).not.toContain('Opportunities');
    expect(onJump).toHaveBeenCalledWith(uciLine(...BC5, 'Bg5', 'Nxe4').slice(BC5.length));
    // The back button, then Escape.
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('previews a row while a mouse or focus is in the tree, but not under a moving finger (plan, piece 7)', () => {
    const onPreview = jest.fn<OpenedOpportunity['onPreview']>();
    const onPreviewEnd = jest.fn<() => void>();
    const outside = document.body.appendChild(document.createElement('button'));
    const opened = openedAt(undefined, undefined, { onPreview, onPreviewEnd });
    render({ lesson: GUIDED, opened }, (host) => {
      const bg5 = guideRow(host, '6.Bg5');
      pointer(bg5, 'pointermove', 'touch');
      expect(onPreview).not.toHaveBeenCalled();
      pointer(bg5, 'pointermove', 'mouse');
      pointer(guideRow(host, 'Get there'), 'pointermove', 'mouse');
      // The mouse leaving the row for the page leaves the tree too.
      pointer(bg5, 'pointerout', 'mouse');
      act(() => bg5.focus());
      act(() => outside.focus());
    });
    outside.remove();
    const bg5 = guide.replies.find(({ move }) => move.san === 'Bg5');
    expect(onPreview.mock.calls).toEqual([
      [guideRowPreview(guide, bg5)],
      [guideRowPreview(guide)],
      [guideRowPreview(guide, bg5)],
    ]);
    expect(onPreviewEnd).toHaveBeenCalledTimes(2);
  });

  it('previews a held row while another row is previewed', () => {
    jest.useFakeTimers();
    const onPreview = jest.fn<OpenedOpportunity['onPreview']>();
    const opened = openedAt(undefined, undefined, { previewed: guideRowPreview(guide), onPreview });
    render({ lesson: GUIDED, opened }, (host) => {
      const bg5 = guideRow(host, '6.Bg5');
      press(bg5, 'mousedown');
      act(() => jest.advanceTimersByTime(1000));
      press(bg5, 'mouseup');
    });
    jest.useRealTimers();
    const bg5 = guide.replies.find(({ move }) => move.san === 'Bg5');
    expect(onPreview.mock.calls).toEqual([[guideRowPreview(guide, bg5)]]);
  });

  it('previews a held row until the finger lifts, and jumps nowhere', () => {
    jest.useFakeTimers();
    const onJump = jest.fn<OpenedOpportunity['onJump']>();
    const onPreview = jest.fn<OpenedOpportunity['onPreview']>();
    const onPreviewEnd = jest.fn<() => void>();
    const opened = openedAt(onJump, undefined, { onPreview, onPreviewEnd });
    render({ lesson: GUIDED, opened }, (host) => {
      const bg5 = guideRow(host, '6.Bg5');
      press(bg5, 'mousedown');
      act(() => jest.advanceTimersByTime(1000));
      expect(onPreview).toHaveBeenCalledTimes(1);
      expect(onPreviewEnd).not.toHaveBeenCalled();
      press(bg5, 'mouseup');
    });
    jest.useRealTimers();
    expect(onPreviewEnd).toHaveBeenCalledTimes(1);
    expect(onJump).not.toHaveBeenCalled();
  });

  it('ends its preview when it closes while previewing', () => {
    const onPreviewEnd = jest.fn<() => void>();
    const previewed = guideRowPreview(guide);
    const opened = openedAt(undefined, undefined, { previewed, onPreviewEnd });
    render({ lesson: GUIDED, opened }, () => expect(onPreviewEnd).not.toHaveBeenCalled());
    expect(onPreviewEnd).toHaveBeenCalledTimes(1);
  });

  it('folds a branch with its chevron', () => {
    render({ lesson: GUIDED, opened: openedAt() }, (host) => {
      const fold = host.querySelector<HTMLElement>('[aria-label="Lines after Bg5"]')!;
      expect(fold.getAttribute('aria-expanded')).toBe('true');
      act(() => fold.click());
      expect(fold.getAttribute('aria-expanded')).toBe('false');
    });
  });

  it('lets the row that guides a saved set-up list it, and forget it', () => {
    const { reply } = guide.cause!;
    const again: SavedSetup = {
      ...SAVED,
      line: uciLine(...BC5),
      lines: [{ uci: reply.move.uci, cost: 0.3, answer: reply.answer!.uci }],
    };
    const onUnsave = jest.fn();
    const saved = { ...NONE_SAVED, setups: [again], onUnsave };
    const shown = render({ lesson: GUIDED, saved }, (host) => {
      act(() => bookmarksIn(host, UNSAVE_TIP)[0].click());
      return host.textContent ?? '';
    });
    expect(shown).not.toContain('Saved');
    expect(onUnsave).toHaveBeenCalledWith(key);
  });

  it('sets the listed set-ups further down its guide under its row, and counts the rest, which open its guide', () => {
    const onGuide = jest.fn<Props['onGuide']>();
    const labels = render({ lesson: GUIDED, onGuide }, (host) => {
      const buttons = [...host.querySelectorAll<HTMLElement>('[role="button"]')];
      act(() => buttons.find((each) => each.textContent?.endsWith('further down'))!.click());
      return buttons.map((each) => each.getAttribute('aria-label') ?? '');
    });
    const at = labels.findIndex((label) => label.startsWith('5...Bc5, likeliest mistake 6.Bg5'));
    const further = labels.findIndex((label) => label.endsWith('further down'));
    // Between them, 6.Bg5 Nxe4 among the rows set in under it.
    expect(labels.slice(at + 1, further)).toContainEqual(expect.stringMatching(/^6\.\.\.Nxe4, /));
    expect(onGuide).toHaveBeenCalledWith(key);
  });

  it('sets in, under its row, the listed set-ups further down the guides of those set in', () => {
    const listed = new Map(
      lessonOpportunities(GUIDED, BAND, []).setups.map((row) => [row.key, row]),
    );
    // 5...Bc5's set-ups further down, and theirs, as far as rows of the list go.
    const under = new Set<string>();
    const descend = (at: string) => {
      for (const { next } of opportunityGuide(GUIDED, at, BAND)?.nested ?? []) {
        if (listed.has(next) && !under.has(next)) {
          under.add(next);
          descend(next);
        }
      }
    };
    descend(key);
    const deeper = [...under].filter(
      (each) => !opportunityGuide(GUIDED, key, BAND)!.nested.some(({ next }) => next === each),
    );
    expect(deeper.length).toBeGreaterThan(0);
    const labels = render({ lesson: GUIDED }, (host) =>
      [...host.querySelectorAll<HTMLElement>('[role="button"]')].map(
        (each) => each.getAttribute('aria-label') ?? '',
      ),
    );
    const at = labels.findIndex((label) => label.startsWith('5...Bc5, likeliest mistake 6.Bg5'));
    const further = labels.findIndex((label) => label.endsWith('further down'));
    const setIn = labels.slice(at + 1, further);
    for (const each of deeper) {
      const { san, line } = listed.get(each)!;
      const label = `${numberedMove(san, line.length)}, `;
      expect(setIn.some((each) => each.startsWith(label))).toBe(true);
    }
  });
});
