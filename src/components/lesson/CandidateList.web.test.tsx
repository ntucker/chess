// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NED } from '@/profile/profile.fixture';

import type { EngineVerdict } from '@/analysis/quality';
import { NO_CHANGE } from '@/evaluation/evaluation';
import { isCountedMistake, type SharedReply, type TrapStep } from '@/lesson/opportunityGuide';
import type { Candidate } from '@/lesson/select';
import type { TrapChance, TrapOdds } from '@/lesson/trapOdds';
import type { NamedPerson } from '@/profile/person';
import { sourceShares } from '@/opportunity/saved';
import type { Guess } from '@/profile/habits';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { type Density, FadingScroll } from '@/theme/Narrow';
import { themes } from '@/theme/theme';

import { CandidateList } from './CandidateList';

// Jest can't load a stylesheet.
jest.mock('@/theme/narrow.css', () => ({}));
// Its font needs Expo's asset registry too.
jest.mock('@/components/Icon', () => ({ Icon: () => null }));

// Silk's own tests cover how the list moves; these check what the list is told: one
// object per mount of it (a new key mounts a new one), and its layoutDependency.
const mockRenders: { list: object; dependency: unknown }[] = [];
/** As the list starts its rows gliding: once each commit's layout effects inside it have run. */
const mockGlide = jest.fn<() => void>();
jest.mock('@reactive/silk-native', () => {
  const silk = jest.requireActual<typeof import('@reactive/silk-native')>('@reactive/silk-native');
  const { useLayoutEffect, useState } = jest.requireActual<typeof import('react')>('react');
  return {
    ...silk,
    MotionList: ({ layoutDependency, children }: Parameters<typeof silk.MotionList>[0]) => {
      const [list] = useState(() => ({}));
      mockRenders.push({ list, dependency: layoutDependency });
      useLayoutEffect(() => mockGlide());
      return children;
    },
  };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const candidate = (uci: string, san: string, rare?: boolean) =>
  ({ move: { uci }, san, from: uci.slice(0, 2), to: uci.slice(2), next: san, rare }) as Candidate;

/** A row of Stockfish's own. */
const engineRow = (uci: string, san: string) => ({ ...candidate(uci, san), engine: true }) as const;

const COMMON = candidate('g1f3', 'Nf3');
const RARE = candidate('h2h4', 'h4', true);
/** Where a step that leads on heads: any position, since these tests don't read it. */
const SET_UP = 'set-up';
/** Steps with each move as a trap's reply, as its guide has it. */
const replySteps = (
  ...replies: (readonly [
    Candidate,
    Partial<Extract<TrapStep, { kind: 'reply' }>> & Omit<SharedReply, 'move'>,
  ])[]
) => {
  const among = replies.map(([{ move, san }, { share, ofGames, sharedBy }]) => ({
    move: { uci: move.uci, san, ply: 1 },
    share,
    ofGames,
    sharedBy,
  }));
  return new Map<string, TrapStep>(
    replies.map(([{ move }, { cost, best = false, answer }]) => [
      move.uci,
      { kind: 'reply', among, cost, mates: false, best, answer },
    ]),
  );
};
/** Odds that trap the opponent in `chance` of games, with `next` the learner's next move where one serves. */
const odds = (
  chance: number,
  next?: string,
  traps: readonly TrapChance[] = [],
  branches: TrapOdds['branches'] = [],
  more = 0,
): TrapOdds => ({ chance, next, traps, branches, more });

type Props = Partial<Parameters<typeof CandidateList>[0]>;

const DEFAULTS: Parameters<typeof CandidateList>[0] = {
  heading: 'Likely replies',
  owner: undefined,
  position: 'start',
  home: 'Evans',
  candidates: [COMMON],
  engineBest: undefined,
  main: undefined,
  book: new Map(),
  verdicts: undefined,
  opportunities: new Set(),
  steps: undefined,
  stepRows: [],
  facingRows: [],
  facing: new Map(),
  trapsBy: undefined,
  person: undefined,
  shareTip: undefined,
  theirs: undefined,
  rare: [RARE],
  rareShown: false,
  onShowRare: () => {},
  marks: new Map(),
  leadsTo: ({ san }) => `the ${san} line`,
  playable: false,
  onPlay: () => {},
  onPoint: () => {},
  onTabOut: () => {},
  leadsAlways: () => false,
  density: 'comfortable',
};

/** A root that renders the list with `props` over the defaults, again on each call. */
function mount() {
  const host = document.createElement('div');
  const root = createRoot(host);
  return {
    host,
    /** Shows the list, in a pane that scrolls where `scrolls`. */
    show: (props: Props, scrolls = false) =>
      act(() =>
        root.render(
          <SilkProvider theme={themes.dark}>
            <SettingsProvider>
              {scrolls ? (
                <FadingScroll>
                  <CandidateList {...DEFAULTS} {...props} />
                </FadingScroll>
              ) : (
                <CandidateList {...DEFAULTS} {...props} />
              )}
            </SettingsProvider>
          </SilkProvider>,
        ),
      ),
    unmount: () => act(() => root.unmount()),
  };
}

/** Renders the list, and reads its host with `read`. */
function render<T>(props: Props, read: (host: HTMLElement) => T) {
  const list = mount();
  list.show(props);
  const result = read(list.host);
  list.unmount();
  return result;
}

/** What a screen reader says of `button` after its label. */
const hintOf = (host: HTMLElement, button: Element) =>
  host.querySelector(`[id="${button.getAttribute('aria-describedby')}"]`)?.textContent;

/** Each row's hint (`hintOf`). */
const hints = (props: Props) =>
  render(props, (host) =>
    [...host.querySelectorAll('[role="button"]')].map((button) => hintOf(host, button)),
  );

/** Each row's shown text, without the hint it says only to screen readers, and its label. */
function rows(props: Props) {
  return render(props, (host) =>
    [...host.querySelectorAll('[role="button"]')].map((button) => {
      const spoken = hintOf(host, button);
      const text = button.textContent ?? '';
      return [spoken ? text.replace(spoken, '') : text, button.getAttribute('aria-label')];
    }),
  );
}

const SHARED = [
  { ...COMMON, share: 0.6 },
  { ...candidate('e2e4', 'e4'), share: 0.4 },
];

/** The line under a row that `toggle` opens, of which it is only a part. */
const lineOf = (toggle: Element) => toggle.parentElement!.parentElement!.parentElement!;

describe('CandidateList', () => {
  it('shows the wait on the row whose move picked the lesson loading, and on no other', () => {
    const waits = (loadingMove?: string) =>
      render({ candidates: SHARED, rare: [], loadingMove }, (host) =>
        [...host.querySelectorAll('[role="button"]')].map(
          (row) => row.querySelector('[role="progressbar"]')?.getAttribute('aria-label') ?? null,
        ),
      );
    expect(waits('e2e4')).toEqual([null, 'Loading the lesson.']);
    expect(waits()).toEqual([null, null]);
  });

  it('checks the row of the move a reviewed game played, and says so in its label', () => {
    const labels = (played?: string) =>
      rows({ candidates: SHARED, rare: [], played }).map(([, label]) => label);
    expect(labels('e2e4')).toEqual([
      expect.not.stringContaining('Played'),
      expect.stringMatching(/^e4, Played in the game/),
    ]);
    expect(labels()).toEqual([
      expect.not.stringContaining('Played'),
      expect.not.stringContaining('Played'),
    ]);
  });

  it("says Stockfish's verdict on a row in its badge and its label", () => {
    const verdicts = new Map([
      [
        'g1f3',
        {
          quality: 'inaccuracy',
          change: { label: '\u22120.4', description: '0.4 pawns worse for you' },
          loss: 0.06,
        },
      ] as const,
    ]);
    const read = (host: HTMLElement) => ({
      badge: host.querySelector('[aria-label="Inaccuracy"]') !== null,
      row: host.querySelector('[role="button"]')?.getAttribute('aria-label'),
    });
    expect(render({ verdicts }, read)).toEqual({
      badge: true,
      row: 'Nf3, Stockfish: Inaccuracy, 0.4 pawns worse for you, the Nf3 line',
    });
    // A row still being judged has neither.
    expect(render({}, read)).toEqual({ badge: false, row: 'Nf3, the Nf3 line' });
  });

  it("shows in pawns how each of the guide's moves changes the position, once Stockfish judges it", () => {
    const nf3 = {
      quality: 'inaccuracy',
      change: { label: '\u22120.4', description: '0.4 pawns worse for you' },
      loss: 0.06,
    } as const;
    const texts = rows({ candidates: SHARED, rare: [], verdicts: new Map([['g1f3', nf3]]) });
    // e4 is still being judged: its column waits empty.
    expect(texts.map(([text]) => text)).toEqual([
      'Nf3Stockfish: Inaccuracy, 0.4 pawns worse for you\u22120.460%the Nf3 line',
      'e440%the e4 line',
    ]);
  });

  it("keeps a badge's room beside a move Stockfish is still judging, so its badge moves nothing", () => {
    const nf3 = {
      quality: 'best',
      change: { label: '0.0', description: 'No change' },
      loss: 0,
    } as const;
    const props = { candidates: SHARED, rare: [], verdicts: new Map([['g1f3', nf3]]) };
    // Each title: its move, then its badge or the room for one.
    const titles = render(props, (host) =>
      [...host.querySelectorAll('[role="button"]')].map((row) => {
        const title = row.firstElementChild!.children[1]!;
        return [...title.children].map((part) => {
          const { width, height } = getComputedStyle(part);
          return part.textContent || `${width} by ${height}`;
        });
      }),
    );
    expect(titles[1]).toEqual(['e4', '16px by 16px']);
    expect(titles[0]).toHaveLength(2);
  });

  it("points out the other side's marked mistake with its cost in its badge's tooltip, once judged, where asked", () => {
    const mistake = { ...COMMON, move: { uci: 'g1f3', mistake: {} } } as Candidate;
    const verdicts = new Map([
      [
        'g1f3',
        {
          quality: 'blunder',
          change: { label: '+2.4', description: '2.4 pawns better for you' },
          loss: 0.26,
        },
      ] as const,
    ]);
    const read = (props: Props) =>
      render(props, (host) => {
        const row = host.querySelector('[role="button"]')!;
        // The row's own numbers are pawns and shares: its cost is only in words.
        expect(row.textContent).not.toContain('\u221226%');
        return {
          cost: row.textContent.includes('gives away 26% of the winning chances'),
          label: row.getAttribute('aria-label'),
        };
      });
    const judged = 'Nf3, Stockfish: Blunder, 2.4 pawns better for you';
    expect(read({ candidates: [mistake], verdicts, opportunities: new Set(['g1f3']) })).toEqual({
      cost: true,
      label: `${judged}. An opportunity: this mistake gives away 26% of the winning chances, the Nf3 line`,
    });
    // Not yet judged: the dot alone. Not asked: an ordinary row.
    expect(read({ candidates: [mistake], opportunities: new Set(['g1f3']) })).toEqual({
      cost: false,
      label: 'Nf3, the Nf3 line',
    });
    expect(read({ candidates: [mistake], verdicts })).toEqual({
      cost: false,
      label: `${judged}, the Nf3 line`,
    });
    // A mistake Stockfish rates best gives nothing away, so it shows no cost.
    const best = new Map([
      [
        'g1f3',
        { quality: 'best', change: { label: '0.0', description: NO_CHANGE }, loss: -0.004 },
      ] as const,
    ]);
    // Nor beside an opened guide's # (its answer mates).
    expect(
      read({
        candidates: [mistake],
        verdicts,
        opportunities: new Set(['g1f3']),
        steps: new Map([['g1f3', { kind: 'reply', among: [], mates: true, best: false }]]),
      }),
    ).toEqual({ cost: false, label: `${judged}, Your answer mates, the Nf3 line` });
    expect(
      read({ candidates: [mistake], verdicts: best, opportunities: new Set(['g1f3']) }),
    ).toEqual({ cost: false, label: 'Nf3, Stockfish: Best move, the Nf3 line' });
  });

  it("names the other side's traps by colour where a review uses its lesson", () => {
    const next = { kind: 'leads', to: SET_UP, name: 'Pin that backfires', next: true } as const;
    const mates = { kind: 'reply', among: [], cost: 0.26, best: false, mates: true } as const;
    render(
      {
        candidates: SHARED,
        rare: [],
        trapsBy: 'black',
        steps: new Map<string, TrapStep>([
          [SHARED[0].move.uci, next],
          [SHARED[1].move.uci, mates],
        ]),
      },
      (host) => {
        const labels = [...host.querySelectorAll('[role="button"]')].map((row) =>
          row.getAttribute('aria-label'),
        );
        expect(labels[0]).toContain('Black sets Pin that backfires next');
        expect(labels[1]).toContain("Black's answer mates");
        expect(host.textContent).toContain("one of Black's moves sets the trap");
      },
    );
  });

  it("tells each row's step in an opportunity's trap, at either density", () => {
    const nxe4 = { uci: 'f6e4', san: 'Nxe4', ply: 12 };
    /** The row's label, and whether its text shows each of `shown`. */
    const stepped = (step: TrapStep, shown: string[], density: Density = 'comfortable') =>
      render(
        {
          candidates: [COMMON],
          rare: [],
          steps: new Map([['g1f3', step]]),
          opportunities: new Set(isCountedMistake(step) ? ['g1f3'] : []),
          density,
        },
        (host) => {
          const row = host.querySelector('[role="button"]')!;
          return [
            row.getAttribute('aria-label'),
            shown.filter((text) => row.textContent.includes(text)),
          ];
        },
      );
    const MISTAKE = 'An opportunity: this mistake gives away 26% of the winning chances';
    expect(stepped({ kind: 'enters', to: SET_UP }, ['Sets the trap'], 'compact')).toEqual([
      'Nf3, Sets the trap',
      ['Sets the trap'],
    ]);
    expect(
      stepped({ kind: 'leads', to: SET_UP, name: 'Pin that backfires' }, ['Leads to Pin']),
    ).toEqual(['Nf3, Leads to Pin that backfires', ['Leads to Pin']]);
    expect(stepped({ kind: 'leads', to: SET_UP }, ['Leads to a trap'])).toEqual([
      'Nf3, Leads to a trap',
      ['Leads to a trap'],
    ]);
    // Where the learner's next move sets the trap and no games are counted, a check says so.
    const next = { kind: 'leads', to: SET_UP, name: 'Pin that backfires', next: true } as const;
    expect(stepped(next, ['You set Pin that backfires next', 'set-up is done'])).toEqual([
      'Nf3, You set Pin that backfires next',
      ['You set Pin that backfires next', 'set-up is done'],
    ]);
    // A mistake says the guide's cost, not on the row (whose numbers are pawns and shares);
    // one whose answer mates shows its # instead.
    const mistake = { kind: 'reply', among: [], cost: 0.26, best: false, answer: nxe4 } as const;
    expect(stepped({ ...mistake, mates: false }, ['26%', '#', 'Then Nxe4!'])).toEqual([
      `Nf3, ${MISTAKE}, Then Nxe4!`,
      ['Then Nxe4!'],
    ]);
    expect(stepped({ ...mistake, mates: true }, ['26%', '#', 'Then Nxe4!'])).toEqual([
      'Nf3, Your answer mates, Then Nxe4!',
      ['#', 'Then Nxe4!'],
    ]);
    expect(
      stepped({ kind: 'reply', among: [], mates: false, best: true, answer: nxe4 }, ['Then Nxe4']),
    ).toEqual(['Nf3, The best defence, Then Nxe4', ['Then Nxe4']]);
    expect(stepped({ kind: 'answer', punishes: nxe4, mates: false }, ['Punishes Nxe4'])).toEqual([
      'Nf3, Punishes Nxe4',
      ['Punishes Nxe4'],
    ]);
    expect(stepped({ kind: 'answer', mates: false }, ['Keeps the trap'])).toEqual([
      'Nf3, Keeps the trap',
      ['Keeps the trap'],
    ]);
  });

  it('heads the rows with whose moves they are, on a wide panel', () => {
    const text = render({ owner: 'White' }, (host) => host.textContent);
    expect(text).toContain("White's Likely replies");
  });

  it("only speaks a compact list's heading, which takes no room", () => {
    const heading = render({ owner: 'White', density: 'compact' }, (host) => {
      const text = [...host.querySelectorAll('div')].find(
        (div) => div.textContent === "White's Likely replies",
      )!;
      return { opacity: getComputedStyle(text).opacity, position: getComputedStyle(text).position };
    });
    expect(heading).toEqual({ opacity: '0', position: 'absolute' });
  });

  describe('at a position of several guides', () => {
    const under = (row: Candidate, guide: string) => ({ ...row, under: guide });
    const [NF3, E4, D4, C4] = [
      COMMON,
      candidate('e2e4', 'e4'),
      candidate('d2d4', 'd4'),
      candidate('c2c4', 'c4'),
    ];
    /** What the list shows from top to bottom: each guide's name, and each row's move. */
    const order = (props: Props, density: Density) =>
      render({ rare: [], density, ...props }, (host) =>
        [...host.querySelectorAll('[role="heading"], [role="button"]')].map((part) =>
          part.getAttribute('role') === 'heading'
            ? part.textContent
            : part.getAttribute('aria-label')!.split(',')[0],
        ),
      );

    it('puts each guide over its own moves, at either density', () => {
      for (const density of ['comfortable', 'compact'] as const) {
        const candidates = [under(NF3, 'Evans'), under(E4, 'Italian'), under(D4, 'Italian')];
        expect(order({ candidates }, density)).toEqual(['Evans', 'Nf3', 'Italian', 'e4', 'd4']);
        // A move no guide has comes after them, and a rare one shown joins its guide's.
        const mixed = {
          candidates: [under(NF3, 'Evans'), under(E4, 'Italian')],
          stepRows: [D4],
          rare: [under(C4, 'Evans')],
          rareShown: true,
        };
        expect(order(mixed, density).slice(0, 6)).toEqual([
          'Evans',
          'Nf3',
          'c4',
          'Italian',
          'e4',
          'd4',
        ]);
      }
    });

    it('names the guides of a move under it, in the line of where it leads', () => {
      const candidates = [
        { ...NF3, named: ['Vienna'] },
        { ...E4, named: ['Evans', 'Italian'] },
        D4,
      ];
      for (const density of ['comfortable', 'compact'] as const) {
        const drawn = render({ candidates, rare: [], density, leadsAlways: () => true }, (host) =>
          [...host.querySelectorAll('[role="button"]')].map((row) => [
            row.children[0]!.textContent,
            [...(row.children[1]?.firstElementChild?.children ?? [])].map((it) => it.textContent),
            row.getAttribute('aria-label'),
          ]),
        );
        expect(drawn).toEqual([
          ['Nf3', ['Vienna', 'the Nf3 line'], 'Nf3, Vienna, the Nf3 line'],
          ['e4', ['Evans, Italian', 'the e4 line'], 'e4, Evans, Italian, the e4 line'],
          ['d4', ['the d4 line'], 'd4, the d4 line'],
        ]);
      }
    });
  });

  it('leaves where each row leads to the idea card in a compact list', () => {
    expect(rows({ density: 'compact' })[0]).toEqual(['Nf3', 'Nf3']);
  });

  it('keeps where each row leads in a compact list where nothing else names it', () => {
    expect(rows({ density: 'compact', leadsAlways: () => true })[0]).toEqual([
      'Nf3the Nf3 line',
      'Nf3, the Nf3 line',
    ]);
  });

  it("runs a row's caption under its numbers, which sit side by side", () => {
    const nf3 = {
      quality: 'best',
      change: { label: '0.0', description: 'No change' },
      loss: 0,
    } as const;
    const props = {
      candidates: SHARED,
      rare: [],
      leadsAlways: () => true,
      verdicts: new Map([['g1f3', nf3]]),
    } as const;
    // After the move's line: its score, then its share, then where it leads.
    for (const density of ['comfortable', 'compact'] as const) {
      expect(rows({ ...props, density })[0]![0]).toMatch(/^Nf3.*0\.060%the Nf3 line$/);
    }
  });

  describe('against a person', () => {
    const props = {
      theirs: { name: 'Ned', games: 9, rated: '1800–1999' },
      candidates: [8, 1, 0].map((theirGames, n) => ({
        ...[COMMON, candidate('e2e4', 'e4'), candidate('d2d4', 'd4')][n],
        theirGames,
        share: theirGames / 9,
      })),
      rare: [],
      leadsTo: () => undefined,
    } satisfies Props;

    it('counts the games they played each move in, and says which is no habit', () => {
      expect(rows(props)).toEqual([
        [expect.stringMatching(/^Nf38(?!\/| of)/), 'Nf3, Played in 8 of their 9 games'],
        [
          expect.stringMatching(/^e41(?!\/| of).*May not repeat it/),
          'e4, May not repeat it, Played in 1 of their 9 games',
        ],
        [expect.stringMatching(/^d40.*Never played it$/), 'd4, Played in none of their 9 games'],
      ]);
    });

    it('sets beside each how often players at their level play it', () => {
      const atLevel = (share: number) => ({ atLevel: { share, sharedBy: undefined } });
      const compared = {
        ...props,
        candidates: props.candidates.map((row, n) => ({ ...row, ...atLevel([0.3, 0.5, 0.2][n]!) })),
      };
      for (const density of ['comfortable', 'compact'] as const) {
        expect(rows({ ...compared, density }).map(([, label]) => label)).toEqual([
          'Nf3, Played in 8 of their 9 games, and in 30% of lichess games at 1800–1999',
          'e4, May not repeat it, Played in 1 of their 9 games, and in 50% of lichess games at 1800–1999',
          'd4, Played in none of their 9 games, and in 20% of lichess games at 1800–1999',
        ]);
      }
      // One nothing counts at their level says so little once, not in its hint again.
      const uncounted = [...compared.candidates.slice(0, 2), props.candidates[2]!];
      const list = { ...compared, candidates: uncounted };
      expect(rows(list).at(-1)![1]).toBe('d4, Played in none of their 9 games');
      expect(hints(list).at(-1)).toBe('Shows this move on the board');
    });

    it('marks a guess of their moves as one, and why it is likelier than for their level', () => {
      const guess = (n: number, share: number, level: number, played: number): Guess => ({
        uci: props.candidates[n].move.uci,
        share,
        level,
        similar: { played, expected: 1 },
      });
      const guessed = {
        ...props,
        candidates: props.candidates.map(({ theirGames: _, ...row }) => row),
        theirs: {
          name: 'Ned',
          rated: 'about 1800',
          rating: 1800,
          guesses: [guess(0, 0.34, 0.07, 5), guess(1, 0.3, 0.4, 1), guess(2, 0.004, 0.03, 0)],
        },
      } satisfies Props;
      const tip = (share: string, level: string) =>
        `A guess: Ned plays this ${share} of the time, against ${level} for players rated about 1800, as Maia estimates`;
      expect(rows(guessed)).toEqual([
        [
          expect.stringMatching(/^Nf3~34%.*From similar positions/),
          `Nf3, From similar positions, ${tip('34%', '7%')}`,
        ],
        [expect.stringMatching(/^e4~30%/), `e4, ${tip('30%', '40%')}`],
        [expect.stringMatching(/^d4<1%/), `d4, ${tip('<1%', '3%')}`],
      ]);
      expect(hints(guessed)[0]).toContain('In similar positions Ned played this about 5 times.');
      expect(rows({ ...guessed, density: 'compact' })[0][0]).toMatch(/^Nf3~34%.*Similar positions/);
      // Striped bars, in the key too.
      const striped = (host: HTMLElement) => host.querySelectorAll('svg path').length;
      expect(render(guessed, striped)).toBe(4);
      expect(render(props, striped)).toBe(0);
      expect(render(guessed, (host) => host.textContent)).toContain('Ned,guessedrated about 1800');
    });

    it('says in the key which of their games it counts, where only one format does', () => {
      const theirs = { ...props.theirs, speed: 'rapid' } as const;
      expect(render({ ...props, theirs }, (host) => host.textContent)).toContain(
        'Ned,9 rapid games here',
      );
    });

    it("keeps the bars and the key as they are when the level's shares arrive", () => {
      const counted = props.candidates.map((row) => ({
        ...row,
        atLevel: { share: 0.3, sharedBy: undefined },
      }));
      for (const density of ['compact', 'comfortable'] as const) {
        const { host, show, unmount } = mount();
        const drawn = () => ({
          bars: [...host.querySelectorAll('[role="button"] div')]
            .filter((div) => getComputedStyle(div).height === '4px')
            .map((track) => {
              const { width, height } = getComputedStyle(track.parentElement!);
              return { width, height, ticks: track.parentElement!.childElementCount - 1 };
            }),
          key: host.textContent.includes('Ned,9 games hererated 1800–1999'),
        });
        show({ ...props, density });
        const before = drawn();
        show({ ...props, density, candidates: counted });
        const after = drawn();
        expect(before.bars.map(({ ticks }) => ticks)).toEqual([0, 0, 0]);
        expect(after).toEqual({
          ...before,
          bars: before.bars.map((bar) => ({ ...bar, ticks: 1 })),
        });
        expect(before.key).toBe(density === 'comfortable');
        if (density === 'compact') {
          show({ ...props, density, theirs: undefined });
          expect(drawn().bars).toEqual([]);
        }
        unmount();
      }
    });

    it("says a saved guide's reply rests on one game, with nobody played against now", () => {
      const steps = replySteps([COMMON, { share: 1, ofGames: 1, sharedBy: NED }]);
      const [[text, label]] = rows({ ...props, theirs: undefined, candidates: [COMMON], steps });
      // No key says of how many games.
      expect(text).toMatch(/^Nf31\/1/);
      expect(label).toContain('May not repeat it, played in their one counted game');
    });

    it("says so whatever source the list's shares come from", () => {
      const steps = replySteps([COMMON, { share: 1 / 3, ofGames: 3, sharedBy: NED }]);
      const best = engineRow('f8b4', 'Bb4+');
      const labelsOf = (props: Pick<Props, 'candidates' | 'live'>) =>
        rows({ rare: [], engineBest: best, steps, ...props }).map(([, label]) => label);
      const once = expect.stringContaining('May not repeat it');
      expect(labelsOf({ candidates: SHARED })).toEqual([
        once,
        expect.not.stringContaining('repeat'),
        expect.not.stringContaining('repeat'),
      ]);
      for (const source of [
        { from: 'lichess', band: 1400 },
        { from: 'maia', rating: 1500 },
      ] as const) {
        const live = { shares: { g1f3: 0.5 }, source };
        const [label] = labelsOf({ candidates: SHARED, live });
        expect(label).toMatch(/May not repeat it.*50%/);
      }
    });

    it("says nothing of a habit on Stockfish's best, which is no reply of the guide's or theirs", () => {
      const [, , , best] = rows({ ...props, engineBest: candidate('g2g3', 'g3') });
      expect(best[1]).toBe('g3, top engine move, Played in none of their 9 games');
    });

    it('shows only the count of a move they never played on a compact row', () => {
      const texts = rows({ ...props, density: 'compact' }).map(([text]) => text);
      expect(texts[0]).toMatch(/^Nf38(?!\/| of)/);
      expect(texts[1]).toMatch(/^e41(?!\/| of).*May not repeat it/);
      expect(texts[2]).toMatch(/^d40(?!.*Never)/);
    });

    it('says how often each move traps them, and under it which is no habit, dimming one never played', () => {
      const step = { kind: 'leads', to: SET_UP, odds: odds(0.21, '...Bc5') } as const;
      const steps = new Map(props.candidates.map(({ move }) => [move.uci, step]));
      const read = render({ ...props, steps }, (host) =>
        [...host.querySelectorAll('[aria-label*="Traps after"]')].map((toggle) => ({
          under: lineOf(toggle).textContent,
          color: getComputedStyle(toggle.firstElementChild!).color,
        })),
      );
      expect(read[0].under).not.toMatch(/repeat it|Never/);
      expect(read[1].under).toMatch(/^Traps them, with ...Bc521%.*May not repeat it/);
      expect(read[2].under).toMatch(/^Traps them, with ...Bc521%.*Never played it$/);
      expect(read[1].color).toBe(read[0].color);
      expect(read[2].color).not.toBe(read[0].color);
      const [, , once] = rows({ ...props, steps, density: 'compact' });
      expect(once[0]).toMatch(/^e41(?!\/| of)/);
      expect(once[1]).toBe(
        'e4, Traps with ...Bc5, in 21% of games, May not repeat it, Played in 1 of their 9 games',
      );
    });
  });

  it("lists the other side's guides' moves after the toggle of the rare ones, under whose they are", () => {
    const theirs: Candidate = {
      ...candidate('e2e4', 'e4'),
      facing: true,
      under: "Black's guide: Anti-London",
    };
    const facing = new Map([['e2e4', 'Anti-London punishes this']]);
    for (const density of ['comfortable', 'compact'] as const) {
      const text = render({ density, facingRows: [theirs], facing }, (host) => host.textContent!);
      const at = [
        /\+?1 (more|rarer)/,
        /Black's guide: Anti-London/,
        /Anti-London punishes this/,
      ].map((words) => text.search(words));
      expect(at).not.toContain(-1);
      expect(at).toEqual([...at].sort((a, b) => a - b));
    }
  });

  it('folds the rare rows into a short last row in a compact list', () => {
    const toggle = (props: Props) => rows({ density: 'compact', ...props }).at(-1);
    expect(toggle({})).toEqual(['+1 more', 'Show 1 rarer replies']);
    expect(toggle({ rareShown: true })).toEqual(['Fewer', 'Hide rarer replies']);
  });

  it('says whose games the shares count on the heading, only while shares show', () => {
    const tip = 'Percentages: how often Lichess players rated 1400–1599 play each move.';
    const hint = (props: Props) =>
      render({ shareTip: tip, rare: [], ...props }, (host) => host.innerHTML.includes(tip));
    expect(hint({ candidates: SHARED })).toBe(true);
    // A lone move's share isn't shown, so there's nothing to explain.
    expect(hint({ candidates: [SHARED[0]] })).toBe(false);
    // Nor beside Stockfish's row, which has no share.
    const best = engineRow('f8b4', 'Bb4+');
    expect(hint({ candidates: [SHARED[0]], engineBest: best })).toBe(false);
    expect(hint({ candidates: [COMMON, candidate('e2e4', 'e4')] })).toBe(false);
    // An opened guide's reply shows its share on a lone row too, so the heading says whose games.
    expect(hint({ candidates: [COMMON], steps: replySteps([COMMON, { share: 0.05 }]) })).toBe(true);
  });

  it("names a saved guide's own source where only its shares show", () => {
    const counted = 'Percentages: the lesson’s games.';
    const source = { from: 'maia', rating: 1500 } as const;
    const estimated = sourceShares(source);
    const tipsIn = (element: Element) =>
      [counted, estimated].filter((tip) => element.innerHTML.includes(tip));
    const read = <T,>(props: Props, at: (host: HTMLElement) => T) =>
      render({ shareTip: counted, rare: [], ...props }, at);
    const tipped = (props: Props) => read(props, tipsIn);
    const rowTips = (props: Props) =>
      read(props, (host) => [...host.querySelectorAll('[role="button"]')].map(tipsIn));
    const reply = { share: 0.05, sharedBy: source };
    expect(tipped({ candidates: [COMMON], steps: replySteps([COMMON, reply]) })).toEqual([
      estimated,
    ]);
    // The guide's own shares are the lesson's counts.
    expect(tipped({ candidates: SHARED })).toEqual([counted]);
    // Beside them, a reply another source estimates shows no share: they wouldn't compare.
    const added = candidate('h2h4', 'h4');
    const mixed = { candidates: SHARED, stepRows: [added], steps: replySteps([added, reply]) };
    expect(tipped(mixed)).toEqual([counted]);
    expect(rowTips({ ...mixed, density: 'compact' })).toEqual([[counted], [], []]);
  });

  it('names where a share asked for live comes from, beside the guide and past it', () => {
    const counted = 'Percentages: the lesson’s games.';
    const lichess = {
      shares: { f8b4: 0.1, d7d5: 0.5 },
      source: { from: 'lichess', band: 1400 },
    } as const;
    const live = /Counted: how often lichess players rated 1400–1599 play each move/;
    const maia = /Estimates: how often players rated about 1500 play each move/;
    const tipsIn = (element: Element) =>
      [
        element.innerHTML.includes(counted) ? 'lesson' : '',
        live.test(element.innerHTML) ? 'live' : '',
        maia.test(element.innerHTML) ? 'maia' : '',
      ].join('');
    const rowTips = (props: Props) =>
      render({ shareTip: counted, rare: [], density: 'compact', ...props }, (host) =>
        [...host.querySelectorAll('[role="button"]')].map(tipsIn),
      );
    const best = engineRow('f8b4', 'Bb4+');
    // Stockfish's best beside the guide's rows: every row takes its live share.
    expect(rowTips({ candidates: SHARED, engineBest: best, live: lichess })).toEqual([
      'live',
      '',
      '',
    ]);
    // A guide's lone move, which it counts no games for, takes a live share beside Stockfish's best.
    expect(rowTips({ candidates: [COMMON], engineBest: best, live: lichess })).toEqual([
      'live',
      '',
    ]);
    // Where too few games reach the position, every row takes Maia's estimate.
    const thin = { shares: { g1f3: 0.3 }, source: { from: 'maia', rating: 1500 } } as const;
    expect(rowTips({ candidates: SHARED, engineBest: best, live: thin })).toEqual(['maia', '', '']);
    // Past the guide, Stockfish's rows all take live shares: the heading names lichess.
    const top = [best, candidate('d7d5', 'd5')];
    const heading = render({ shareTip: counted, rare: [], candidates: top, live: lichess }, tipsIn);
    expect(heading).toEqual('live');
    // A trap's reply takes its live share too, not its guide's, so the rows compare.
    const replies = render(
      {
        shareTip: counted,
        rare: [],
        candidates: top,
        live: lichess,
        steps: replySteps([top[1], { share: 0.05 }]),
      },
      (host) => host.textContent,
    );
    expect(replies).toContain('50%');
    expect(replies).not.toMatch(/\b5%/);
  });

  it('says whose games the shares count once, on the top share, in a compact list', () => {
    const tip = 'Percentages: who plays each move.';
    const tips = render(
      { candidates: SHARED, rare: [], shareTip: tip, density: 'compact' },
      (host) => host.innerHTML.split(tip).length - 1,
    );
    expect(tips).toBe(1);
  });

  it('says a row that only previews shows its move, and never calls it unavailable', () => {
    const [row] = render({ candidates: SHARED, rare: [] }, (host) =>
      [...host.querySelectorAll('[role="button"]')].map((button) => ({
        disabled: button.getAttribute('aria-disabled'),
        hint: hintOf(host, button),
      })),
    );
    expect(row).toEqual({ disabled: null, hint: 'Shows this move on the board' });
  });

  it('describes a row with what its tooltips explain, and what a press does', () => {
    const tip = 'Percentages: who plays each move.';
    const described = hints({
      candidates: SHARED,
      rare: [],
      shareTip: tip,
      density: 'compact',
      playable: true,
    });
    // A compact list says whose games the shares count on the top share only.
    expect(described).toEqual([
      `Plays this move. Percentages: who plays each move`,
      'Plays this move',
    ]);
  });

  it("says a row's parts in the order it draws them, then in its hint what else they mean", () => {
    const played = { uci: 'f8b4', book: true, risk: 'sharp' } as const;
    const row = { ...candidate('f8b4', 'Bb4+'), move: played, share: 0.6 };
    const read = (host: HTMLElement) => {
      const button = host.querySelector('[role="button"]')!;
      return {
        label: button.getAttribute('aria-label'),
        hint: hintOf(host, button),
      };
    };
    const props = {
      candidates: [row, SHARED[1]],
      rare: [],
      played: 'f8b4',
      density: 'compact',
      shareTip: 'Percentages: who plays each move.',
      marks: new Map([['f8b4', 'seen'] as const]),
      steps: new Map([['f8b4', { kind: 'leads', to: SET_UP, odds: odds(0.2) } as const]]),
      verdicts: new Map([
        ['f8b4', { quality: 'best', change: { label: '0.0', description: NO_CHANGE }, loss: 0 }],
      ] as const),
    } as const;
    expect(render(props, read)).toEqual({
      label:
        'Bb4+, Book move, Stockfish: Best move, Played in the game, sharp, Traps them, ' +
        'in 20% of games, played in 60% of games, seen',
      // Nothing between the book move's sentence and the chance's: the label says the verdict and where it was played.
      hint: expect.stringMatching(
        /^Shows this move on the board\. Book move: the guide's own move\. After this move: .*\. Percentages: who plays each move$/,
      ),
    });
  });

  it('labels a book move also where only another guide at the position calls it one', () => {
    const read = (host: HTMLElement) =>
      host.querySelector('[role="button"]')!.getAttribute('aria-label');
    const props = { candidates: [COMMON], rare: [] } as const;
    expect(render(props, read)).toBe('Nf3, the Nf3 line');
    expect(render({ ...props, book: new Map([['g1f3', 'book']]) }, read)).toMatch(
      /^Nf3, Book move/,
    );
  });

  it('shows a row its explanations as keyboard focus lands on it, and not as a click focuses it', () => {
    const list = mount();
    document.body.append(list.host);
    list.show({
      candidates: SHARED,
      rare: [],
      shareTip: 'Percentages: who plays each move.',
      density: 'compact',
      verdicts: new Map([
        [
          'g1f3',
          {
            quality: 'inaccuracy',
            change: { label: '\u22120.4', description: '0.4 pawns worse for you' },
            loss: 0.06,
          },
        ] as const,
      ]),
    });
    const [top] = list.host.querySelectorAll<HTMLElement>('[role="button"]');
    const tooltip = () => document.querySelector('[role="tooltip"]')?.textContent;
    // As a click focuses, and as the keyboard does: only then the browser matches :focus-visible.
    const focusVisible = (visible: boolean) =>
      Object.defineProperty(top, 'matches', {
        configurable: true,
        value: (selector: string) =>
          selector === ':focus-visible' ? visible : Element.prototype.matches.call(top, selector),
      });
    focusVisible(false);
    act(() => top.focus());
    expect(tooltip()).toBeUndefined();
    act(() => top.blur());
    focusVisible(true);
    act(() => top.focus());
    // Each under what it explains, in the row's order: the verdict's badge, then the share.
    expect(tooltip()).toBe(
      'Stockfish: Inaccuracy, 0.4 pawns worse for you60%Percentages: who plays each move.',
    );
    const parts = document.querySelector('[role="tooltip"]')!.firstElementChild!.children;
    expect([...parts].map((part) => part.textContent)).toEqual([
      'Stockfish: Inaccuracy, 0.4 pawns worse for you',
      '60%Percentages: who plays each move.',
    ]);
    act(() => top.blur());
    expect(tooltip()).toBeUndefined();
    list.unmount();
    list.host.remove();
  });

  it("judges a Stockfish row as any other, and holds its badge's room until then", () => {
    const engine = engineRow('g1f3', 'Nf3');
    const judged = {
      quality: 'inaccuracy',
      change: { label: '\u22120.4', description: '0.4 pawns worse for you' },
      loss: 0.04,
    } as const;
    const [row] = rows({ candidates: [engine], rare: [], verdicts: new Map([['g1f3', judged]]) });
    expect(row).toEqual([
      'Nf3Stockfish: Inaccuracy, 0.4 pawns worse for you\u22120.4the Nf3 line',
      'Nf3, Stockfish: Inaccuracy, 0.4 pawns worse for you, the Nf3 line',
    ]);
    expect(rows({ candidates: [engine], rare: [], verdicts: new Map() })).toEqual([
      ['Nf3the Nf3 line', 'Nf3, the Nf3 line'],
    ]);
  });

  it("lists Stockfish's moves after the guide's, marked as top engine moves", () => {
    const best = engineRow('f8b4', 'Bb4+');
    const verdicts = new Map([
      [
        'f8b4',
        { quality: 'best', change: { label: '0.0', description: NO_CHANGE }, loss: 0 },
      ] as const,
    ]);
    const props = { rare: [], engineBest: best, verdicts };
    const why = "Top engine move: Stockfish's best reply here, not one the guide teaches";
    // A lone guide move shows no share; Nf3 is still being judged, Stockfish's best changes nothing.
    expect(rows(props)).toEqual([
      ['Nf3the Nf3 line', 'Nf3, the Nf3 line'],
      [`Bb4+${why}0.0the Bb4+ line`, 'Bb4+, top engine move, the Bb4+ line'],
    ]);
    // Its hint says why to screen readers too.
    expect(hints(props)).toEqual([expect.not.stringContaining(why), expect.stringContaining(why)]);
  });

  it("shows an opened guide's replies' shares, and in pawns how each judged row changes the position, among Stockfish's top moves", () => {
    const judged = (label: string): EngineVerdict => ({
      quality: 'good',
      change: { label, description: 'Stockfish' },
      loss: 0,
    });
    const answer = { uci: 'c8g4', san: 'Bg4+', ply: 18 };
    const bxc3 = engineRow('b2c3', 'bxc3');
    const ke2 = candidate('e1e2', 'Ke2');
    const texts = rows({
      candidates: [bxc3, engineRow('e1f2', 'Kf2')],
      rare: [],
      stepRows: [ke2],
      steps: replySteps(
        [bxc3, { share: 0.91, best: true }],
        [ke2, { share: 0.04, cost: 0.17, answer }],
      ),
      verdicts: new Map([
        ['b2c3', judged('0.0')],
        ['e1f2', judged('+2.9')],
        [
          'e1e2',
          {
            quality: 'mistake',
            change: { label: '+4.6', description: '4.6 pawns better for you' },
            loss: 0.17,
          },
        ] as const,
      ]),
      opportunities: new Set(['e1e2']),
    }).map(([text]) => text);
    expect(texts[0]).toMatch(/0\.091%the bxc3 line$/);
    // Kf2 is no reply of the guide's: no share.
    expect(texts[1]).toMatch(/\+2\.9the Kf2 line$/);
    expect(texts[2]).toMatch(/\+4\.64%Then Bg4\+!$/);
  });

  it("lists the moves only an opportunity serves after Stockfish's, with hollow dots", () => {
    const best = engineRow('f8b4', 'Bb4+');
    const added = candidate('c7c5', 'c5');
    const props = {
      rare: [],
      engineBest: best,
      stepRows: [added],
      steps: new Map([['c7c5', { kind: 'leads', to: SET_UP } as const]]),
    };
    expect(rows(props).map(([, label]) => label)).toEqual([
      'Nf3, the Nf3 line',
      'Bb4+, top engine move, the Bb4+ line',
      // Its step in place of where it leads.
      'c5, Leads to a trap',
    ]);
    // The board draws no arrow for it at rest, so its dot is hollow, as a rare row's.
    const dots = render(props, (host) =>
      [...host.querySelectorAll('[role="button"]')].map(
        (row) => getComputedStyle(row.firstElementChild!.firstElementChild!).borderTopWidth,
      ),
    );
    expect(dots).toEqual(['0px', '0px', '2px']);
  });

  describe('a row that traps the opponent', () => {
    const A = { name: 'Trap A', chance: 0.12 };
    const B = { name: 'Trap B', chance: 0.09 };
    const BC5 = { move: '...Bc5', chance: 0.21, traps: [A, B] };
    const H5 = { move: '...h5', chance: 0.15, traps: [{ name: 'Trap C', chance: 0.15 }] };
    /** ...Bc5 alone, and as the better of two. */
    const ONE = odds(0.21, '...Bc5', [A, B]);
    const TWO = odds(0.21, '...Bc5', [A, B], [{ options: [BC5, H5] }]);
    const stepsOf = (after: TrapOdds) =>
      new Map([['g1f3', { kind: 'leads', to: SET_UP, odds: after } as const]]);
    /** The row, and the button that opens its traps. */
    const parts = (host: HTMLElement) =>
      [...host.querySelectorAll<HTMLElement>('[role="button"]')] as [HTMLElement, HTMLElement];
    const press = (button: HTMLElement) => act(() => button.click());
    /** The text of each piece of text under `node`, in order. */
    const texts = (node: Element): string[] =>
      node.children.length && [...node.childNodes].every((child) => child.nodeType !== 3)
        ? [...node.children].flatMap(texts)
        : node.textContent
          ? [node.textContent.trim()].filter(Boolean)
          : [];

    /** What opens under the caption, by group: each line, with its chance. */
    const linesUnder = (toggle: HTMLElement) =>
      [...(lineOf(toggle).nextElementSibling?.firstElementChild?.children ?? [])].map((group) =>
        texts(group).join(' '),
      );

    it('says how often it does by the best line, whose next move it names', () => {
      const read = (props: Props) =>
        render({ rare: [], ...props }, (host) => {
          const [row, toggle] = parts(host);
          return [row.getAttribute('aria-label'), toggle.textContent];
        });
      expect(read({ steps: stepsOf(TWO) })).toEqual([
        'Nf3, Traps them, with ...Bc5, in 21% of games',
        'Traps them, with ...Bc5',
      ]);
      expect(read({ steps: stepsOf(TWO), density: 'compact' })[1]).toBe('Traps with ...Bc5');
      expect(read({ steps: stepsOf(odds(0.004)) })).toEqual([
        'Nf3, Traps them, in <1% of games',
        'Traps them',
      ]);
      // Short of certain never reads 100%.
      expect(read({ steps: stepsOf(odds(0.996)) })[0]).toContain('in 99% of games');
      expect(read({ steps: stepsOf(ONE), trapsBy: 'black' })[1]).toBe('Traps White, with ...Bc5');
      const enters = new Map([['g1f3', { kind: 'enters', to: SET_UP, odds: ONE } as const]]);
      expect(read({ steps: enters })).toEqual([
        'Nf3, Sets the trap, the opponent is trapped in 21% of games',
        'Sets the trap',
      ]);
    });

    it('names the guides of its move before the button that opens it', () => {
      const candidates = [{ ...COMMON, named: ['Evans', 'Italian'] }];
      for (const density of ['comfortable', 'compact'] as const) {
        render({ rare: [], candidates, steps: stepsOf(ONE), density }, (host) => {
          const [row, toggle] = parts(host);
          expect(texts(host).filter((text) => text === 'Evans, Italian')).toHaveLength(1);
          expect(lineOf(toggle).textContent).toMatch(/^Evans, ItalianTraps /);
          expect(toggle.textContent).not.toContain('Evans');
          expect(row.getAttribute('aria-label')).toMatch(/^Nf3, Evans, Italian, Traps /);
        });
      }
    });

    it("opens to each of the learner's options with its traps, and closes", () => {
      const list = mount();
      const onPlay = jest.fn();
      list.show({ rare: [], playable: true, onPlay, steps: stepsOf(TWO) });
      const [, toggle] = parts(list.host);
      expect(toggle.getAttribute('aria-label')).toBe('Traps them, with ...Bc5. Traps after Nf3');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(linesUnder(toggle)).toEqual([]);
      press(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(linesUnder(toggle)).toEqual([
        'If you play ...Bc5 21% Trap A 12% Trap B 9% If you play ...h5 15% Trap C 15%',
      ]);
      press(toggle);
      expect(linesUnder(toggle)).toEqual([]);
      // Opening is not playing the row's move, but a press beside the toggle is, for a pointer alone.
      expect(onPlay).not.toHaveBeenCalled();
      const line = lineOf(toggle);
      expect([line.getAttribute('role'), line.tabIndex]).toEqual([null, -1]);
      press(line);
      expect(onPlay).toHaveBeenCalledTimes(1);
      list.unmount();
    });

    it('explains its chance to a finger, which neither plays the move nor opens the traps', () => {
      const list = mount();
      document.body.append(list.host);
      const onPlay = jest.fn();
      list.show({ rare: [], playable: true, onPlay, steps: stepsOf(ONE) });
      const [, toggle] = parts(list.host);
      const chance = toggle.nextElementSibling as HTMLElement;
      // A finger's press, as the browser tells it.
      for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true });
        act(() => void chance.dispatchEvent(Object.assign(event, { pointerType: 'touch' })));
      }
      const tooltip = document.querySelector('[role="tooltip"]')?.textContent;
      expect(tooltip).toContain('how often players at the chosen level play');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(onPlay).not.toHaveBeenCalled();
      list.unmount();
      list.host.remove();
    });

    /** The lines a row opens to, by group. */
    const opened = (after: TrapOdds, person?: NamedPerson) =>
      render({ rare: [], steps: stepsOf(after), person }, (host) => {
        const [, toggle] = parts(host);
        press(toggle);
        return linesUnder(toggle);
      });

    it('heads one line with its move where one serves, and counts the traps past the first few', () => {
      expect(opened(ONE)).toEqual(['If you play ...Bc5 21% Trap A 12% Trap B 9%']);
      const traps = Array.from({ length: 7 }, (_, i) => ({ name: `Trap ${i}`, chance: 0.1 }));
      expect(opened(odds(0.7, undefined, traps)).join(' ')).toBe(
        `${traps
          .slice(0, 5)
          .map(({ name }) => `${name} 10%`)
          .join(' ')} 2 more 20%`,
      );
    });

    it("groups the options by the opponent's reply where the best one depends on it", () => {
      const reply = (move: string, share: number) => ({ move, share });
      const after = odds(
        0.3,
        undefined,
        [A, B],
        [
          { options: [{ chance: 0.12, traps: [A] }] },
          { reply: reply('Be2', 0.4), options: [BC5, H5] },
          { reply: reply('h3', 0.3), options: [H5] },
          { reply: reply('a3', 0.1), options: [H5] },
        ],
        2,
      );
      expect(opened(after)).toEqual([
        'Straight away 12% Trap A 12%',
        'After Be2 (played 40%) If you play ...Bc5 21% Trap A 12% Trap B 9% If you play ...h5 15% Trap C 15%',
        'After h3 (played 30%) If you play ...h5 15% Trap C 15%',
        // One it had no room for, and two too rare to tell apart.
        '3 more replies',
      ]);
    });

    it("marks the outermost chance that rests on one of a person's games", () => {
      const marks = (opens: TrapOdds) =>
        opened(opens)
          .join(' ')
          .match(/only one of the games counted/g)?.length ?? 0;
      const one = { ...A, once: true } as const;
      const option = { ...BC5, traps: [one, { ...B, once: true }] } as const;
      // The row's own mark covers all it opens to.
      const whole = { ...odds(0.12, '...Bc5', [one]), once: true } as const;
      const [[, label]] = rows({ rare: [], steps: stepsOf(whole) });
      expect(label).toContain('in 12% of games, may not repeat it');
      expect(marks(whole)).toBe(0);
      // Two games, each its own trap; then an option that is one of them.
      expect(marks(odds(0.21, '...Bc5', option.traps))).toBe(2);
      // The two past the first five share a line, marked where both would be.
      const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
      const seven = (once: readonly string[]) =>
        names.map((name) =>
          once.includes(name)
            ? ({ name, chance: 0.1, once: true } as const)
            : { name, chance: 0.1 },
        );
      expect(marks(odds(0.7, undefined, seven(['F', 'G'])))).toBe(1);
      expect(marks(odds(0.7, undefined, seven(['F'])))).toBe(0);
      const single = { ...option, traps: [one], once: true } as const;
      expect(marks(odds(0.21, undefined, [A, B], [{ options: [single, H5] }]))).toBe(1);
      // A reply played once, whose options count from there on.
      const reply = { move: 'Be2', share: 1 / 3, ofGames: 3 };
      const split = odds(0.1, undefined, [A, B], [{ reply, options: [single] }]);
      expect(marks(split)).toBe(1);
      expect(marks({ ...split, once: true })).toBe(0);
      // Under it, an option not marked itself leaves its traps unmarked too.
      const further = odds(0.1, undefined, [A, B], [{ reply, options: [option] }]);
      expect(marks(further)).toBe(1);
      expect(marks({ ...further, once: true })).toBe(0);
    });

    it("heads a person's reply with its count in their games", () => {
      const reply = { move: 'Be2', share: 2 / 3, ofGames: 3 };
      const after = odds(0.1, undefined, [A, B], [{ reply, options: [BC5, H5] }]);
      expect(opened(after, { ...NED, speed: 'rapid' })[0]).toContain(
        'After Be2 (played in 2 of their 3 rapid games) If you play',
      );
    });

    it('scrolls an opened row into view, but not one the list comes back with', () => {
      const list = mount();
      const props = { rare: [], steps: stepsOf(ONE) };
      const scroller = () =>
        [...list.host.querySelectorAll<HTMLElement>('*')].find(
          (element) => getComputedStyle(element).overflowY === 'auto',
        )!;
      // jsdom lays nothing out: each element at its place in a pane 200 tall, the row's foot past it.
      const rects = jest
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          return this === scroller()
            ? new DOMRect(0, 0, 300, 200)
            : new DOMRect(0, 150 - scroller().scrollTop, 300, 100);
        });
      list.show({ ...props, position: 'a' }, true);
      // Before the rows glide to their places: from then on, a row's box says where it was.
      let atGlide = 0;
      mockGlide.mockImplementation(() => {
        atGlide = scroller().scrollTop;
      });
      press(parts(list.host)[1]);
      expect(atGlide).toBeGreaterThan(0);
      mockGlide.mockReset();
      scroller().scrollTop = 0;
      list.show({ ...props, position: 'b' }, true);
      list.show({ ...props, position: 'a' }, true);
      expect(parts(list.host)[1].getAttribute('aria-expanded')).toBe('true');
      expect(scroller().scrollTop).toBe(0);
      rects.mockRestore();
      list.unmount();
    });

    it('opens one row at a time, and none once the board moves on', () => {
      const list = mount();
      const step = { kind: 'leads', to: SET_UP, odds: ONE } as const;
      const props = {
        candidates: SHARED,
        rare: [],
        steps: new Map([
          ['g1f3', step],
          ['e2e4', step],
        ]),
      };
      const open = () =>
        [...list.host.querySelectorAll('[aria-expanded="true"]')].map((toggle) =>
          toggle.getAttribute('aria-label'),
        );
      const toggle = (san: string) =>
        list.host.querySelector<HTMLElement>(`[aria-label$="Traps after ${san}"]`)!;
      list.show({ ...props, position: 'a' });
      press(toggle('Nf3'));
      press(toggle('e4'));
      expect(open()).toEqual(['Traps them, with ...Bc5. Traps after e4']);
      list.show({ ...props, position: 'b' });
      expect(open()).toEqual([]);
      list.unmount();
    });

    it("leaves a Tab to the row's own traps, and only then moves on to the notes", () => {
      const list = mount();
      const onTabOut = jest.fn();
      list.show({ rare: [], steps: stepsOf(ONE), onTabOut });
      const [row, toggle] = parts(list.host);
      const tab = (button: HTMLElement) =>
        act(() => {
          button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        });
      tab(row);
      expect(onTabOut).not.toHaveBeenCalled();
      tab(toggle);
      expect(onTabOut).toHaveBeenCalledTimes(1);
      list.unmount();
    });
  });

  describe('motion', () => {
    beforeEach(() => {
      mockRenders.length = 0;
    });
    /** Each render of the list: which mount it is (from 0), and the change it fades rows for. */
    const renders = () => {
      const mounts = [...new Set(mockRenders.map(({ list }) => list))];
      return mockRenders.map(({ list, dependency }) => [mounts.indexOf(list), dependency]);
    };

    it('fades rows in for showing rare ones, and starts a new position afresh', () => {
      const list = mount();
      list.show({ position: 'a' });
      list.show({ position: 'a', rareShown: true });
      list.show({ position: 'b' });
      list.unmount();
      const [[, hidden], [, shown]] = renders();
      expect(shown).not.toBe(hidden);
      expect(renders()).toEqual([
        [0, hidden],
        [0, shown],
        [1, hidden],
      ]);
    });

    it('keeps the list and its change when a deeper search re-ranks rows, so they glide unfaded', () => {
      const other = candidate('d2d4', 'd4');
      const list = mount();
      list.show({ candidates: [COMMON, other] });
      list.show({ candidates: [other, COMMON] });
      list.unmount();
      const [[, change]] = renders();
      expect(renders()).toEqual([
        [0, change],
        [0, change],
      ]);
    });
  });
});
